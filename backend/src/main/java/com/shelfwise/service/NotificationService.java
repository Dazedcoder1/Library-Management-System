package com.shelfwise.service;

import com.shelfwise.domain.Notification;
import com.shelfwise.domain.NotificationType;
import com.shelfwise.domain.User;
import com.shelfwise.repository.NotificationRepository;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.NotificationDto;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;

@Service
public class NotificationService {

    private final NotificationRepository repo;
    private final Clock clock;

    public NotificationService(NotificationRepository repo, Clock clock) {
        this.repo = repo;
        this.clock = clock;
    }

    public void notify(User user, NotificationType type, String title, String message, String link) {
        Notification n = new Notification();
        n.setUser(user);
        n.setType(type);
        n.setTitle(ActivityService.truncate(title, 160));
        n.setMessage(ActivityService.truncate(message, 500));
        n.setLink(link);
        n.setCreatedAt(clock.instant());
        repo.save(n);
    }

    @Transactional(readOnly = true)
    public List<NotificationDto> list(User user) {
        return repo.findByUserIdOrderByCreatedAtDescIdDesc(user.getId(), PageRequest.of(0, 50)).stream()
                .map(n -> new NotificationDto(n.getId(), n.getType(), n.getTitle(), n.getMessage(), n.getLink(),
                        n.isRead(), n.getCreatedAt()))
                .toList();
    }

    @Transactional(readOnly = true)
    public long unreadCount(User user) {
        return repo.countByUserIdAndReadFalse(user.getId());
    }

    @Transactional
    public void markRead(Long id, User user) {
        Notification n = repo.findById(id).orElseThrow(() -> ApiException.notFound("Notification"));
        if (!n.getUser().getId().equals(user.getId())) throw ApiException.notFound("Notification");
        n.setRead(true);
    }

    @Transactional
    public void markAllRead(User user) {
        repo.markAllRead(user.getId());
    }
}
