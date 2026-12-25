package com.mirro.board;

import com.mirro.board.BoardDtos.BoardDto;
import com.mirro.common.ApiException;
import com.mirro.permission.BoardAccess;
import com.mirro.permission.MemberDto;
import com.mirro.permission.Role;
import com.mirro.user.UserDirectory;
import com.mirro.user.UserDirectory.UserRef;
import com.mirro.workspace.WorkspaceService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Creating, listing, renaming and deleting boards, and managing who is on them. */
@Service
public class BoardService {

    private final JdbcClient jdbc;
    private final BoardAccess access;
    private final WorkspaceService workspaces;
    private final UserDirectory users;

    public BoardService(JdbcClient jdbc, BoardAccess access, WorkspaceService workspaces, UserDirectory users) {
        this.jdbc = jdbc;
        this.access = access;
        this.workspaces = workspaces;
        this.users = users;
    }

    /** Workspace OWNERs and EDITORs may create boards. The creator becomes the board OWNER. */
    @Transactional
    public BoardDto create(UUID workspaceId, UUID userId, String title) {
        workspaces.requireRole(workspaceId, userId, Role.EDITOR);
        UUID id = UUID.randomUUID();
        String clean = title.trim();
        jdbc.sql("INSERT INTO boards (id, workspace_id, title, created_by) VALUES (:id, :ws, :title, :user)")
                .param("id", id).param("ws", workspaceId).param("title", clean).param("user", userId).update();
        grantRole(id, userId, Role.OWNER);
        return new BoardDto(id, workspaceId, clean, Role.OWNER);
    }

    /** Every board the user can open: directly shared with them, or in a workspace they belong to. */
    public List<BoardDto> listForUser(UUID userId) {
        return jdbc.sql("""
                        SELECT b.id, b.workspace_id, b.title, COALESCE(bm.role, wm.role) AS role
                        FROM boards b
                        LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = :u
                        LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = :u
                        WHERE b.deleted_at IS NULL AND COALESCE(bm.role, wm.role) IS NOT NULL
                        ORDER BY b.created_at DESC
                        """)
                .param("u", userId)
                .query((rs, n) -> new BoardDto(rs.getObject("id", UUID.class),
                        rs.getObject("workspace_id", UUID.class), rs.getString("title"),
                        Role.valueOf(rs.getString("role"))))
                .list();
    }

    public BoardDto get(UUID boardId, UUID userId) {
        Role role = access.require(boardId, userId, Role.VIEWER);
        return jdbc.sql("SELECT id, workspace_id, title FROM boards WHERE id = :id")
                .param("id", boardId)
                .query((rs, n) -> new BoardDto(rs.getObject("id", UUID.class),
                        rs.getObject("workspace_id", UUID.class), rs.getString("title"), role))
                .single();
    }

    @Transactional
    public BoardDto rename(UUID boardId, UUID userId, String title) {
        access.require(boardId, userId, Role.OWNER);
        jdbc.sql("UPDATE boards SET title = :t WHERE id = :id")
                .param("t", title.trim()).param("id", boardId).update();
        return get(boardId, userId);
    }

    /** Soft delete: the row stays (deleted_at is set) so nothing is lost by accident. */
    @Transactional
    public void delete(UUID boardId, UUID userId) {
        access.require(boardId, userId, Role.OWNER);
        jdbc.sql("UPDATE boards SET deleted_at = CURRENT_TIMESTAMP WHERE id = :id")
                .param("id", boardId).update();
    }

    public List<MemberDto> members(UUID boardId, UUID userId) {
        access.require(boardId, userId, Role.OWNER);
        return jdbc.sql("""
                        SELECT u.id, u.email, u.display_name, m.role
                        FROM board_members m
                        JOIN users u ON u.id = m.user_id
                        WHERE m.board_id = :b
                        ORDER BY u.email
                        """)
                .param("b", boardId)
                .query((rs, n) -> new MemberDto(rs.getObject("id", UUID.class), rs.getString("email"),
                        rs.getString("display_name"), Role.valueOf(rs.getString("role"))))
                .list();
    }

    /** Add a person to the board, or change their role. Only the board OWNER may do this. */
    @Transactional
    public MemberDto setMember(UUID boardId, UUID actorId, String email, String roleText) {
        access.require(boardId, actorId, Role.OWNER);
        Role role = Role.parse(roleText);
        UserRef target = users.requireByEmail(email);
        Optional<Role> current = currentBoardRole(boardId, target.id());
        if (current.isPresent() && current.get() == Role.OWNER && role != Role.OWNER) {
            ensureAnotherOwner(boardId, target.id());
        }
        grantRole(boardId, target.id(), role);
        return new MemberDto(target.id(), target.email(), target.displayName(), role);
    }

    @Transactional
    public void removeMember(UUID boardId, UUID actorId, UUID targetUserId) {
        access.require(boardId, actorId, Role.OWNER);
        Role current = currentBoardRole(boardId, targetUserId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "That person is not a board member"));
        if (current == Role.OWNER) {
            ensureAnotherOwner(boardId, targetUserId);
        }
        jdbc.sql("DELETE FROM board_members WHERE board_id = :b AND user_id = :u")
                .param("b", boardId).param("u", targetUserId).update();
    }

    /**
     * Gives a user a role on a board WITHOUT checking permissions. Only call it after the caller
     * has been checked (setMember does that) or the right has been proven (a valid share link).
     */
    public void grantRole(UUID boardId, UUID userId, Role role) {
        int updated = jdbc.sql("UPDATE board_members SET role = :r WHERE board_id = :b AND user_id = :u")
                .param("r", role.name()).param("b", boardId).param("u", userId).update();
        if (updated == 0) {
            jdbc.sql("INSERT INTO board_members (board_id, user_id, role) VALUES (:b, :u, :r)")
                    .param("b", boardId).param("u", userId).param("r", role.name()).update();
        }
    }

    private Optional<Role> currentBoardRole(UUID boardId, UUID userId) {
        return jdbc.sql("SELECT role FROM board_members WHERE board_id = :b AND user_id = :u")
                .param("b", boardId).param("u", userId)
                .query(String.class).optional().map(Role::valueOf);
    }

    /** A board must never be left without an owner. */
    private void ensureAnotherOwner(UUID boardId, UUID excludedUserId) {
        Integer others = jdbc.sql("""
                        SELECT COUNT(*) FROM board_members
                        WHERE board_id = :b AND role = 'OWNER' AND user_id <> :u
                        """)
                .param("b", boardId).param("u", excludedUserId)
                .query(Integer.class).single();
        if (others == null || others == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "A board needs at least one owner");
        }
    }
}
