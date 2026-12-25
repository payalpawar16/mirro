package com.mirro.permission;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

/** Body for "add this person with this role" (workspace or board). */
public record MemberRequest(@NotBlank @Email String email, @NotBlank String role) {
}
