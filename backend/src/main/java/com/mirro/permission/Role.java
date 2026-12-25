package com.mirro.permission;

import com.mirro.common.ApiException;
import org.springframework.http.HttpStatus;

/**
 * The four roles. The ORDER matters: each role includes everything the roles before it can do.
 * VIEWER (read) < COMMENTER (+ comment) < EDITOR (+ edit objects) < OWNER (+ manage board and people).
 */
public enum Role {
    VIEWER, COMMENTER, EDITOR, OWNER;

    /** True if this role is the same as, or stronger than, the required one. */
    public boolean atLeast(Role required) {
        return this.ordinal() >= required.ordinal();
    }

    /** Reads a role from user input such as "editor". Unknown text gives a 400 error. */
    public static Role parse(String text) {
        try {
            return Role.valueOf(text.trim().toUpperCase());
        } catch (IllegalArgumentException | NullPointerException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Unknown role '" + text + "'. Use OWNER, EDITOR, COMMENTER or VIEWER");
        }
    }
}
