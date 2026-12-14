package com.shelfwise.service;

import com.shelfwise.domain.Role;
import com.shelfwise.domain.User;
import com.shelfwise.repository.UserRepository;
import com.shelfwise.security.TokenService;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserRepository users;
    private final UserService userService;
    private final PasswordEncoder encoder;
    private final TokenService tokens;
    private final DtoMapper mapper;
    private final ActivityService activity;
    private final SettingsService settings;

    public AuthService(UserRepository users, UserService userService, PasswordEncoder encoder, TokenService tokens,
                       DtoMapper mapper, ActivityService activity, SettingsService settings) {
        this.settings = settings;
        this.users = users;
        this.userService = userService;
        this.encoder = encoder;
        this.tokens = tokens;
        this.mapper = mapper;
        this.activity = activity;
    }

    @Transactional
    public AuthResponse register(RegisterRequest req) {
        if (!settings.current().isAllowRegistration()) {
            throw ApiException.forbidden("New sign-ups are closed. Ask the library for an account.");
        }
        User u = userService.create(req.fullName(), req.email(), req.phone(), req.password(), Role.MEMBER);
        activity.record(u, "REGISTERED", "joined the library");
        return respond(u);
    }

    /** Creates the first admin account, and names the library, on a library that has no accounts yet. */
    @Transactional
    public AuthResponse setup(SetupRequest req) {
        if (!userService.needsSetup()) {
            throw ApiException.conflict("This library is already set up. Sign in instead.");
        }
        User u = userService.create(req.fullName(), req.email(), null, req.password(), Role.ADMIN);
        if (req.libraryName() != null && !req.libraryName().isBlank()) {
            settings.rename(req.libraryName().trim());
        }
        activity.record(u, "LIBRARY_SET_UP", "set up the library");
        return respond(u);
    }

    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest req) {
        User u = users.findByEmailIgnoreCase(req.email().trim())
                .filter(found -> encoder.matches(req.password(), found.getPasswordHash()))
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "That email and password don't match."));
        return respond(u);
    }

    @Transactional
    public UserDto updateProfile(User user, ProfileRequest req) {
        User u = userService.require(user.getId());
        u.setFullName(req.fullName().trim());
        u.setPhone(UserService.blankToNull(req.phone()));
        return mapper.user(u);
    }

    @Transactional
    public void changePassword(User user, PasswordChangeRequest req) {
        User u = userService.require(user.getId());
        if (!encoder.matches(req.currentPassword(), u.getPasswordHash())) {
            throw ApiException.badRequest("Your current password isn't right.");
        }
        u.setPasswordHash(encoder.encode(req.newPassword()));
    }

    private AuthResponse respond(User u) {
        TokenService.IssuedToken t = tokens.issue(u);
        return new AuthResponse(t.token(), t.expiresAt(), mapper.user(u));
    }
}
