package com.mirro.auth;

import com.mirro.user.User;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JwtServiceTest {

    private static final String SECRET = "unit-test-secret-unit-test-secret-1234";

    private final JwtService jwt = new JwtService(SECRET, 24);

    @Test
    void tokenRoundTripKeepsUserDetails() {
        User user = new User("a@example.com", "Alice", "hash");
        AuthenticatedUser parsed = jwt.parse(jwt.issue(user)).orElseThrow();
        assertEquals(user.getId(), parsed.id());
        assertEquals("a@example.com", parsed.email());
        assertEquals("Alice", parsed.displayName());
    }

    @Test
    void expiredTokenIsRejected() {
        User user = new User("a@example.com", "Alice", "hash");
        String expired = jwt.issue(user, Duration.ofSeconds(-30));
        assertTrue(jwt.parse(expired).isEmpty());
    }

    @Test
    void tamperedOrGarbageTokenIsRejected() {
        User user = new User("a@example.com", "Alice", "hash");
        String token = jwt.issue(user);
        assertTrue(jwt.parse(token + "x").isEmpty());
        assertTrue(jwt.parse("not-a-token").isEmpty());
    }

    @Test
    void tokenSignedWithAnotherSecretIsRejected() {
        User user = new User("a@example.com", "Alice", "hash");
        JwtService other = new JwtService("a-completely-different-secret-value-9999", 24);
        assertTrue(jwt.parse(other.issue(user)).isEmpty());
    }

    @Test
    void shortSecretIsRefused() {
        assertThrows(IllegalStateException.class, () -> new JwtService("short", 24));
    }
}
