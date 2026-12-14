package com.shelfwise.service;

import com.shelfwise.domain.Activity;
import com.shelfwise.domain.User;
import com.shelfwise.repository.ActivityRepository;
import org.springframework.stereotype.Service;

import java.time.Clock;

/** Audit trail shown on the dashboard. Details read as a phrase after the actor's name. */
@Service
public class ActivityService {

    private final ActivityRepository repo;
    private final Clock clock;

    public ActivityService(ActivityRepository repo, Clock clock) {
        this.repo = repo;
        this.clock = clock;
    }

    public void record(User actor, String action, String details) {
        String name = actor == null ? "System" : actor.getFullName();
        Long id = actor == null ? null : actor.getId();
        repo.save(new Activity(id, name, action, truncate(details, 500), clock.instant()));
    }

    static String truncate(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }
}
