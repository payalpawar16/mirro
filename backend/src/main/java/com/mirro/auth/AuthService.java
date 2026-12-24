package com.mirro.auth;

import com.mirro.auth.AuthDtos.AuthResponse;
import com.mirro.auth.AuthDtos.LoginRequest;
import com.mirro.auth.AuthDtos.RegisterRequest;
import com.mirro.auth.AuthDtos.UserDto;
import com.mirro.common.ApiException;
import com.mirro.user.User;
import com.mirro.user.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The business logic of registering and logging in. */
@Service
public class AuthService {

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwt;

    public AuthService(UserRepository users, PasswordEncoder encoder, JwtService jwt) {
        this.users = users;
        this.encoder = encoder;
        this.jwt = jwt;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String email = normalize(request.email());
        if (users.existsByEmail(email)) {
            throw new ApiException(HttpStatus.CONFLICT, "Email already registered");
        }
        // The password is stored only as a BCrypt hash, never as plain text.
        User user = users.save(new User(email, request.displayName().trim(),
                encoder.encode(request.password())));
        return toResponse(user);
    }

    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest request) {
        User user = users.findByEmail(normalize(request.email()))
                .orElseThrow(AuthService::badCredentials);
        if (!encoder.matches(request.password(), user.getPasswordHash())) {
            throw badCredentials();
        }
        return toResponse(user);
    }

    private AuthResponse toResponse(User user) {
        return new AuthResponse(jwt.issue(user),
                new UserDto(user.getId(), user.getEmail(), user.getDisplayName()));
    }

    /** Same message for "no such email" and "wrong password", so attackers cannot find which emails exist. */
    private static ApiException badCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Invalid email or password");
    }

    private static String normalize(String email) {
        return email.trim().toLowerCase();
    }
}
