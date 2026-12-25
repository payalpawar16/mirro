package com.mirro.permission;

import java.util.UUID;

/** A person and their role, shown in member lists. */
public record MemberDto(UUID userId, String email, String displayName, Role role) {
}
