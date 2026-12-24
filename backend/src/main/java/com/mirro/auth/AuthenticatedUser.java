package com.mirro.auth;

import java.util.UUID;

/** The logged-in user for the current request, read from the JWT. */
public record AuthenticatedUser(UUID id, String email, String displayName) {
}
