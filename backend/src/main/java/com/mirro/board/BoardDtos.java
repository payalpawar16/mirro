package com.mirro.board;

import com.mirro.permission.Role;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.UUID;

public final class BoardDtos {

    private BoardDtos() {
    }

    /** A board plus the caller's role on it. */
    public record BoardDto(UUID id, UUID workspaceId, String title, Role role) {
    }

    public record TitleRequest(@NotBlank @Size(max = 200) String title) {
    }

    /** expiresInHours is optional: leave it out for a link that never expires. */
    public record ShareLinkRequest(@NotBlank String role,
                                   @Min(1) @Max(8760) Integer expiresInHours) {
    }

    public record ShareLinkDto(String token, Role role, OffsetDateTime expiresAt, boolean revoked) {
    }
}
