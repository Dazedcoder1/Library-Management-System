package com.shelfwise.security;

import com.shelfwise.domain.User;
import com.shelfwise.domain.UserStatus;
import com.shelfwise.repository.UserRepository;
import com.shelfwise.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

import java.util.Optional;

/** Looks up the signed-in user from the request's token. */
@Component
public class CurrentUser {

    private final UserRepository users;

    public CurrentUser(UserRepository users) {
        this.users = users;
    }

    public Optional<User> find() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (!(auth instanceof JwtAuthenticationToken jwt)) return Optional.empty();
        try {
            return users.findById(Long.valueOf(jwt.getToken().getSubject()));
        } catch (NumberFormatException e) {
            return Optional.empty();
        }
    }

    /** The signed-in user. Suspended accounts can still sign in to see their account and pay fines. */
    public User get() {
        return find().orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "Please sign in again."));
    }

    public User requireActive() {
        User user = get();
        if (user.getStatus() != UserStatus.ACTIVE) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Your account is suspended. Please contact the library.");
        }
        return user;
    }
}
