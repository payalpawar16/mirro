package com.mirro.board;

import com.mirro.board.BoardDtos.BoardDto;
import com.mirro.board.BoardDtos.ShareLinkDto;
import com.mirro.common.ApiException;
import com.mirro.permission.BoardAccess;
import com.mirro.permission.Role;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Share links: a secret URL token that gives whoever opens it (while logged in) a fixed role on a board.
 * Only the board OWNER can create, list or revoke links. A link can never grant OWNER.
 */
@Service
public class ShareLinkService {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcClient jdbc;
    private final BoardAccess access;
    private final BoardService boards;

    public ShareLinkService(JdbcClient jdbc, BoardAccess access, BoardService boards) {
        this.jdbc = jdbc;
        this.access = access;
        this.boards = boards;
    }

    @Transactional
    public ShareLinkDto create(UUID boardId, UUID actorId, String roleText, Integer expiresInHours) {
        access.require(boardId, actorId, Role.OWNER);
        Role role = Role.parse(roleText);
        if (role == Role.OWNER) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "A share link cannot grant the OWNER role");
        }
        String token = newToken();
        OffsetDateTime expiresAt = expiresInHours == null ? null : OffsetDateTime.now().plusHours(expiresInHours);
        if (expiresAt == null) {
            jdbc.sql("INSERT INTO board_share_links (token, board_id, role, created_by) VALUES (:t, :b, :r, :u)")
                    .param("t", token).param("b", boardId).param("r", role.name()).param("u", actorId).update();
        } else {
            jdbc.sql("""
                            INSERT INTO board_share_links (token, board_id, role, created_by, expires_at)
                            VALUES (:t, :b, :r, :u, :exp)
                            """)
                    .param("t", token).param("b", boardId).param("r", role.name())
                    .param("u", actorId).param("exp", expiresAt).update();
        }
        return new ShareLinkDto(token, role, expiresAt, false);
    }

    public List<ShareLinkDto> list(UUID boardId, UUID actorId) {
        access.require(boardId, actorId, Role.OWNER);
        return jdbc.sql("""
                        SELECT token, role, expires_at, revoked
                        FROM board_share_links WHERE board_id = :b ORDER BY created_at DESC
                        """)
                .param("b", boardId)
                .query((rs, n) -> new ShareLinkDto(rs.getString("token"), Role.valueOf(rs.getString("role")),
                        rs.getObject("expires_at", OffsetDateTime.class), rs.getBoolean("revoked")))
                .list();
    }

    @Transactional
    public void revoke(UUID boardId, UUID actorId, String token) {
        access.require(boardId, actorId, Role.OWNER);
        int updated = jdbc.sql("UPDATE board_share_links SET revoked = TRUE WHERE token = :t AND board_id = :b")
                .param("t", token).param("b", boardId).update();
        if (updated == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Share link not found");
        }
    }

    /**
     * The logged-in user opens a link. They get the link's role on the board,
     * unless they already have the same or a stronger role (a link never lowers anyone's access).
     */
    @Transactional
    public BoardDto join(String token, UUID userId) {
        record Link(UUID boardId, Role role, OffsetDateTime expiresAt, boolean revoked) {
        }
        Link link = jdbc.sql("SELECT board_id, role, expires_at, revoked FROM board_share_links WHERE token = :t")
                .param("t", token)
                .query((rs, n) -> new Link(rs.getObject("board_id", UUID.class),
                        Role.valueOf(rs.getString("role")),
                        rs.getObject("expires_at", OffsetDateTime.class), rs.getBoolean("revoked")))
                .optional()
                .orElseThrow(ShareLinkService::invalidLink);

        boolean expired = link.expiresAt() != null && link.expiresAt().isBefore(OffsetDateTime.now());
        if (link.revoked() || expired || !access.exists(link.boardId())) {
            throw invalidLink();
        }
        Optional<Role> current = access.roleOf(link.boardId(), userId);
        if (current.isEmpty() || !current.get().atLeast(link.role())) {
            boards.grantRole(link.boardId(), userId, link.role());
        }
        return boards.get(link.boardId(), userId);
    }

    /** Same answer for unknown, revoked and expired links, so nothing is revealed. */
    private static ApiException invalidLink() {
        return new ApiException(HttpStatus.NOT_FOUND, "This link is invalid or has expired");
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
