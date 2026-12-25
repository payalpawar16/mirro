package com.mirro.user;

import com.mirro.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.UUID;

/** Looks people up by email so they can be added to workspaces and boards. */
@Service
public class UserDirectory {

    public record UserRef(UUID id, String email, String displayName) {
    }

    private final JdbcClient jdbc;

    public UserDirectory(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public UserRef requireByEmail(String email) {
        return jdbc.sql("SELECT id, email, display_name FROM users WHERE email = :e")
                .param("e", email.trim().toLowerCase())
                .query((rs, n) -> new UserRef(rs.getObject("id", UUID.class),
                        rs.getString("email"), rs.getString("display_name")))
                .optional()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "No user with that email"));
    }

    public UserRef requireById(UUID id) {
        return jdbc.sql("SELECT id, email, display_name FROM users WHERE id = :id")
                .param("id", id)
                .query((rs, n) -> new UserRef(rs.getObject("id", UUID.class),
                        rs.getString("email"), rs.getString("display_name")))
                .optional()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "User not found"));
    }
}
