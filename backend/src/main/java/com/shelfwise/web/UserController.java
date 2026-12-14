package com.shelfwise.web;

import com.shelfwise.domain.Role;
import com.shelfwise.domain.UserStatus;
import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.UserService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/users")
@PreAuthorize(BookController.STAFF)
public class UserController {

    private final UserService users;
    private final CurrentUser current;

    public UserController(UserService users, CurrentUser current) {
        this.users = users;
        this.current = current;
    }

    @GetMapping
    public PageDto<UserDto> search(@RequestParam(required = false) String q,
                                   @RequestParam(required = false) Role role,
                                   @RequestParam(required = false) UserStatus status,
                                   @RequestParam(defaultValue = "0") int page,
                                   @RequestParam(defaultValue = "20") int size) {
        return users.search(q, role, status, page, size);
    }

    @GetMapping("/{id}")
    public UserDto get(@PathVariable Long id) {
        return users.get(id);
    }

    @GetMapping("/by-card/{cardNumber}")
    public UserDto byCard(@PathVariable String cardNumber) {
        return users.byCard(cardNumber);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public UserDto create(@Valid @RequestBody UserCreateRequest req) {
        return users.createByStaff(req, current.get());
    }

    @PutMapping("/{id}")
    public UserDto update(@PathVariable Long id, @Valid @RequestBody UserUpdateRequest req) {
        return users.update(id, req, current.get());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        users.delete(id, current.get());
    }
}
