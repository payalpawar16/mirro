package com.mirro.permission;

import com.mirro.common.ApiException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RoleTest {

    @Test
    void eachRoleIncludesTheWeakerOnes() {
        assertTrue(Role.OWNER.atLeast(Role.EDITOR));
        assertTrue(Role.EDITOR.atLeast(Role.COMMENTER));
        assertTrue(Role.COMMENTER.atLeast(Role.VIEWER));
        assertTrue(Role.EDITOR.atLeast(Role.EDITOR));
    }

    @Test
    void weakerRolesAreNotEnough() {
        assertFalse(Role.VIEWER.atLeast(Role.COMMENTER));
        assertFalse(Role.COMMENTER.atLeast(Role.EDITOR));
        assertFalse(Role.EDITOR.atLeast(Role.OWNER));
    }

    @Test
    void parseIsCaseInsensitiveAndRejectsUnknownText() {
        assertEquals(Role.EDITOR, Role.parse(" editor "));
        assertThrows(ApiException.class, () -> Role.parse("admin"));
        assertThrows(ApiException.class, () -> Role.parse(null));
    }
}
