package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.DashboardService;
import com.shelfwise.service.NotificationService;
import com.shelfwise.service.SettingsService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
public class MiscController {

    private final NotificationService notifications;
    private final DashboardService dashboard;
    private final SettingsService settings;
    private final CurrentUser current;

    public MiscController(NotificationService notifications, DashboardService dashboard, SettingsService settings,
                          CurrentUser current) {
        this.notifications = notifications;
        this.dashboard = dashboard;
        this.settings = settings;
        this.current = current;
    }

    @GetMapping("/notifications")
    public List<NotificationDto> notifications() {
        return notifications.list(current.get());
    }

    @GetMapping("/notifications/unread-count")
    public CountDto unreadCount() {
        return new CountDto(notifications.unreadCount(current.get()));
    }

    @PostMapping("/notifications/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markRead(@PathVariable Long id) {
        notifications.markRead(id, current.get());
    }

    @PostMapping("/notifications/read-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markAllRead() {
        notifications.markAllRead(current.get());
    }

    @GetMapping("/dashboard")
    @PreAuthorize(BookController.STAFF)
    public DashboardDto dashboard() {
        return dashboard.build();
    }

    @GetMapping("/settings")
    public SettingsDto settings() {
        return settings.get();
    }

    @PutMapping("/settings")
    @PreAuthorize("hasRole('ADMIN')")
    public SettingsDto updateSettings(@Valid @RequestBody SettingsDto req) {
        return settings.update(req, current.get());
    }
}
