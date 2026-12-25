package com.mirro.workspace;

import com.mirro.common.ApiException;
import com.mirro.permission.MemberDto;
import com.mirro.permission.Role;
import com.mirro.user.UserDirectory;
import com.mirro.user.UserDirectory.UserRef;
import com.mirro.workspace.WorkspaceDtos.WorkspaceDto;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

/** Workspaces group boards and people. The creator becomes the workspace OWNER. */
@Service
public class WorkspaceService {

    private final JdbcClient jdbc;
    private final UserDirectory users;

    public WorkspaceService(JdbcClient jdbc, UserDirectory users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    @Transactional
    public WorkspaceDto create(UUID userId, String name) {
        UUID id = UUID.randomUUID();
        String clean = name.trim();
        jdbc.sql("INSERT INTO workspaces (id, name, owner_id) VALUES (:id, :name, :owner)")
                .param("id", id).param("name", clean).param("owner", userId).update();
        jdbc.sql("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (:w, :u, :r)")
                .param("w", id).param("u", userId).param("r", Role.OWNER.name()).update();
        return new WorkspaceDto(id, clean, Role.OWNER);
    }

    public List<WorkspaceDto> list(UUID userId) {
        return jdbc.sql("""
                        SELECT w.id, w.name, m.role
                        FROM workspaces w
                        JOIN workspace_members m ON m.workspace_id = w.id
                        WHERE m.user_id = :u
                        ORDER BY w.created_at
                        """)
                .param("u", userId)
                .query((rs, n) -> new WorkspaceDto(rs.getObject("id", UUID.class),
                        rs.getString("name"), Role.valueOf(rs.getString("role"))))
                .list();
    }

    /** 404 if the user is not in the workspace, 403 if their role is too weak. */
    public Role requireRole(UUID workspaceId, UUID userId, Role minimum) {
        Role role = jdbc.sql("SELECT role FROM workspace_members WHERE workspace_id = :w AND user_id = :u")
                .param("w", workspaceId).param("u", userId)
                .query(String.class).optional().map(Role::valueOf)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Workspace not found"));
        if (!role.atLeast(minimum)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "This needs the " + minimum + " role or higher");
        }
        return role;
    }

    /** Only a workspace OWNER can add people. Adding an existing member changes their role. */
    @Transactional
    public MemberDto addMember(UUID workspaceId, UUID actorId, String email, String roleText) {
        requireRole(workspaceId, actorId, Role.OWNER);
        Role role = Role.parse(roleText);
        UserRef target = users.requireByEmail(email);
        int updated = jdbc.sql("UPDATE workspace_members SET role = :r WHERE workspace_id = :w AND user_id = :u")
                .param("r", role.name()).param("w", workspaceId).param("u", target.id()).update();
        if (updated == 0) {
            jdbc.sql("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (:w, :u, :r)")
                    .param("w", workspaceId).param("u", target.id()).param("r", role.name()).update();
        }
        return new MemberDto(target.id(), target.email(), target.displayName(), role);
    }
}
