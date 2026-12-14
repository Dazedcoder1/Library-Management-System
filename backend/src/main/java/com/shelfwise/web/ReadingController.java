package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.ReadingService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** The in-app reader, saved books and reading goals. */
@RestController
@RequestMapping("/api")
public class ReadingController {

    private final ReadingService reading;
    private final CurrentUser current;

    public ReadingController(ReadingService reading, CurrentUser current) {
        this.reading = reading;
        this.current = current;
    }

    /** The whole text of a free book with its chapters. Anyone can read; signing in saves your place. */
    @GetMapping("/books/{id:\\d+}/text")
    public ResponseEntity<BookTextDto> text(@PathVariable Long id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic())
                .body(reading.text(id));
    }

    @PutMapping("/me/reading/{bookId}")
    public ReadingDto saveProgress(@PathVariable Long bookId, @Valid @RequestBody ProgressRequest req) {
        return reading.saveProgress(bookId, req, current.get());
    }

    @DeleteMapping("/me/reading/{bookId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeProgress(@PathVariable Long bookId) {
        reading.removeProgress(bookId, current.get());
    }

    @GetMapping("/me/reading")
    public List<ReadingDto> myReading() {
        return reading.myReading(current.get());
    }

    @GetMapping("/me/stats")
    public ReadingStats stats() {
        return reading.stats(current.get());
    }

    @PutMapping("/me/goal")
    public ReadingStats goal(@Valid @RequestBody GoalRequest req) {
        return reading.setGoal(req, current.get());
    }

    @GetMapping("/me/favorites")
    public List<BookSummary> favorites() {
        return reading.favorites(current.get());
    }

    @PutMapping("/books/{id}/favorite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void favorite(@PathVariable Long id) {
        reading.favorite(id, current.get(), true);
    }

    @DeleteMapping("/books/{id}/favorite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unfavorite(@PathVariable Long id) {
        reading.favorite(id, current.get(), false);
    }
}
