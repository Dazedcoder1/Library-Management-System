package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.AdminService;
import com.shelfwise.service.ReadingService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/** The admin portal's own endpoints. Everything else an admin does uses the regular API. */
@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {

    private final AdminService admin;
    private final ReadingService reading;
    private final CurrentUser current;

    public AdminController(AdminService admin, ReadingService reading, CurrentUser current) {
        this.reading = reading;
        this.admin = admin;
        this.current = current;
    }

    @GetMapping("/overview")
    public AdminOverview overview() {
        return admin.overview();
    }

    @GetMapping("/activity")
    public PageDto<ActivityDto> activity(@RequestParam(required = false) String q,
                                         @RequestParam(required = false) String action,
                                         @RequestParam(defaultValue = "0") int page,
                                         @RequestParam(defaultValue = "30") int size) {
        return admin.activity(q, action, page, size);
    }

    @GetMapping("/activity/actions")
    public List<String> actions() {
        return admin.activityActions();
    }

    @GetMapping("/reviews")
    public PageDto<AdminReviewDto> reviews(@RequestParam(required = false) String q,
                                           @RequestParam(required = false) Integer rating,
                                           @RequestParam(defaultValue = "0") int page,
                                           @RequestParam(defaultValue = "20") int size) {
        return admin.reviews(q, rating, page, size);
    }

    @PostMapping("/users/{id}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@PathVariable Long id, @Valid @RequestBody PasswordResetRequest req) {
        admin.resetPassword(id, req, current.get());
    }

    @PostMapping("/books/bulk")
    public BulkResult bulk(@Valid @RequestBody BulkBooksRequest req) {
        return admin.bulk(req, current.get());
    }

    @GetMapping("/texts")
    public TextStoreStatus texts() {
        return reading.textStatus();
    }

    @PostMapping("/texts")
    public TextStoreStatus storeTexts(@Valid @RequestBody PrefetchRequest req) {
        return reading.storeTexts(req.limit());
    }

    @PostMapping("/gutenberg")
    @ResponseStatus(HttpStatus.CREATED)
    public BookDetail importGutenberg(@Valid @RequestBody GutenbergImportRequest req) {
        return admin.importGutenberg(req, current.get());
    }
}
