package com.shelfwise.domain;

import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "activities")
public class Activity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "actor_id")
    private Long actorId;
    @Column(name = "actor_name", nullable = false)
    private String actorName;
    @Column(nullable = false)
    private String action;
    @Column(nullable = false)
    private String details;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Activity() {}

    public Activity(Long actorId, String actorName, String action, String details, Instant createdAt) {
        this.actorId = actorId;
        this.actorName = actorName;
        this.action = action;
        this.details = details;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public Long getActorId() { return actorId; }
    public String getActorName() { return actorName; }
    public String getAction() { return action; }
    public String getDetails() { return details; }
    public Instant getCreatedAt() { return createdAt; }
}
