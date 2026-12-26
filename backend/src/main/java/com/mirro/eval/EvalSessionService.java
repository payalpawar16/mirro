package com.mirro.eval;

import com.mirro.auth.JwtService;
import com.mirro.permission.Role;
import com.mirro.user.User;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Creates a throw-away board with one user for each role, and returns a login token for each. */
@Service
public class EvalSessionService {

    private final JdbcClient jdbc;
    private final JwtService jwt;
    private final PasswordEncoder encoder;

    public EvalSessionService(JdbcClient jdbc, JwtService jwt, PasswordEncoder encoder) {
        this.jdbc = jdbc;
        this.jwt = jwt;
        this.encoder = encoder;
    }

    @Transactional
    public Map<String, String> create() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        // Nobody knows this password, so these accounts can only be used through their tokens.
        String hash = encoder.encode(UUID.randomUUID().toString());

        User owner = insertUser("owner", suffix, hash);
        User editor = insertUser("editor", suffix, hash);
        User commenter = insertUser("commenter", suffix, hash);
        User viewer = insertUser("viewer", suffix, hash);

        UUID workspaceId = UUID.randomUUID();
        UUID boardId = UUID.randomUUID();
        jdbc.sql("INSERT INTO workspaces (id, name, owner_id) VALUES (:id, :name, :owner)")
                .param("id", workspaceId).param("name", "Evaluation workspace").param("owner", owner.getId())
                .update();
        jdbc.sql("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (:w, :u, :r)")
                .param("w", workspaceId).param("u", owner.getId()).param("r", Role.OWNER.name()).update();
        jdbc.sql("INSERT INTO boards (id, workspace_id, title, created_by) VALUES (:id, :w, :title, :owner)")
                .param("id", boardId).param("w", workspaceId).param("title", "Evaluation board")
                .param("owner", owner.getId()).update();
        addMember(boardId, owner, Role.OWNER);
        addMember(boardId, editor, Role.EDITOR);
        addMember(boardId, commenter, Role.COMMENTER);
        addMember(boardId, viewer, Role.VIEWER);

        Duration lifetime = Duration.ofHours(72);
        Map<String, String> session = new LinkedHashMap<>();
        session.put("board_id", boardId.toString());
        session.put("owner_token", jwt.issue(owner, lifetime));
        session.put("editor_token", jwt.issue(editor, lifetime));
        session.put("commenter_token", jwt.issue(commenter, lifetime));
        session.put("viewer_token", jwt.issue(viewer, lifetime));
        return session;
    }

    private User insertUser(String label, String suffix, String hash) {
        User user = new User("eval-" + label + "-" + suffix + "@eval.mirro.local",
                "Eval " + label, hash);
        jdbc.sql("INSERT INTO users (id, email, display_name, password_hash) VALUES (:id, :email, :name, :hash)")
                .param("id", user.getId()).param("email", user.getEmail())
                .param("name", user.getDisplayName()).param("hash", user.getPasswordHash()).update();
        return user;
    }

    private void addMember(UUID boardId, User user, Role role) {
        jdbc.sql("INSERT INTO board_members (board_id, user_id, role) VALUES (:b, :u, :r)")
                .param("b", boardId).param("u", user.getId()).param("r", role.name()).update();
    }
}
