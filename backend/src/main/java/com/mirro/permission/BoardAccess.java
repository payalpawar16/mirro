package com.mirro.permission;

import com.mirro.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.Optional;
import java.util.UUID;

/**
 * THE one place that decides "what may this user do on this board".
 * Every board endpoint calls require(...) first, so permissions are enforced on the server.
 * The sync server (WebSocket) and the evaluation endpoints will use the same rule.
 *
 * Rule: if the user has a row in board_members, that role wins.
 *       Otherwise the user's workspace role applies.
 *       Otherwise the user has no access.
 */
@Service
public class BoardAccess {

    private final JdbcClient jdbc;

    public BoardAccess(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** True if the board exists and is not deleted. */
    public boolean exists(UUID boardId) {
        Integer count = jdbc.sql("SELECT COUNT(*) FROM boards WHERE id = :id AND deleted_at IS NULL")
                .param("id", boardId).query(Integer.class).single();
        return count != null && count > 0;
    }

    /** The user's role on the board, or empty if the board is missing/deleted or the user has no access. */
    public Optional<Role> roleOf(UUID boardId, UUID userId) {
        Optional<UUID> workspaceId = jdbc
                .sql("SELECT workspace_id FROM boards WHERE id = :id AND deleted_at IS NULL")
                .param("id", boardId).query(UUID.class).optional();
        if (workspaceId.isEmpty()) {
            return Optional.empty();
        }
        Optional<String> boardRole = jdbc
                .sql("SELECT role FROM board_members WHERE board_id = :b AND user_id = :u")
                .param("b", boardId).param("u", userId).query(String.class).optional();
        if (boardRole.isPresent()) {
            return Optional.of(Role.valueOf(boardRole.get()));
        }
        return jdbc
                .sql("SELECT role FROM workspace_members WHERE workspace_id = :w AND user_id = :u")
                .param("w", workspaceId.get()).param("u", userId).query(String.class).optional()
                .map(Role::valueOf);
    }

    /**
     * Returns the user's role, or throws:
     * 404 if the user cannot see the board at all (we do not reveal that it exists),
     * 403 if the user can see it but their role is too weak for this action.
     */
    public Role require(UUID boardId, UUID userId, Role minimum) {
        Role role = roleOf(boardId, userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Board not found"));
        if (!role.atLeast(minimum)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "This needs the " + minimum + " role or higher");
        }
        return role;
    }
}
