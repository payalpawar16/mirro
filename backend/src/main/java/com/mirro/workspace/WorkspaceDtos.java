package com.mirro.workspace;

import com.mirro.permission.Role;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public final class WorkspaceDtos {

    private WorkspaceDtos() {
    }

    /** A workspace plus the caller's role in it. */
    public record WorkspaceDto(UUID id, String name, Role role) {
    }

    public record CreateWorkspaceRequest(@NotBlank @Size(max = 120) String name) {
    }
}
