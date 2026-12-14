package com.shelfwise.web;

import com.shelfwise.config.AppProperties;
import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.AuthService;
import com.shelfwise.service.DtoMapper;
import com.shelfwise.service.UserService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;
    private final CurrentUser current;
    private final DtoMapper mapper;
    private final UserService users;
    private final AppProperties props;
    private final Object setupLock = new Object();

    public AuthController(AuthService auth, CurrentUser current, DtoMapper mapper, UserService users,
                          AppProperties props) {
        this.users = users;
        this.props = props;
        this.auth = auth;
        this.current = current;
        this.mapper = mapper;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest req) {
        return auth.register(req);
    }

    @GetMapping("/setup")
    public SetupStatus setupStatus() {
        return new SetupStatus(users.needsSetup(), props.seedDemo());
    }

    @PostMapping("/setup")
    public AuthResponse setup(@Valid @RequestBody SetupRequest req) {
        // One setup at a time, so two visitors can't both become the first admin.
        synchronized (setupLock) {
            return auth.setup(req);
        }
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest req) {
        return auth.login(req);
    }

    @GetMapping("/me")
    public UserDto me() {
        return mapper.user(current.get());
    }

    @PutMapping("/me")
    public UserDto updateMe(@Valid @RequestBody ProfileRequest req) {
        return auth.updateProfile(current.get(), req);
    }

    @PostMapping("/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody PasswordChangeRequest req) {
        auth.changePassword(current.get(), req);
    }
}
