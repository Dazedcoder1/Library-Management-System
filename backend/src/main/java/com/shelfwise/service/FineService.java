package com.shelfwise.service;

import com.shelfwise.domain.*;
import com.shelfwise.repository.FineRepository;
import com.shelfwise.repository.UserRepository;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.RoundingMode;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
public class FineService {

    private final FineRepository fines;
    private final UserRepository users;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final ActivityService activity;
    private final DtoMapper mapper;
    private final Clock clock;

    public FineService(FineRepository fines, UserRepository users, SettingsService settings,
                       NotificationService notifications, ActivityService activity, DtoMapper mapper, Clock clock) {
        this.fines = fines;
        this.users = users;
        this.settings = settings;
        this.notifications = notifications;
        this.activity = activity;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageDto<FineDto> list(String status, Long memberId, int page, int size) {
        String st = status == null ? "UNPAID" : status.toUpperCase(Locale.ROOT);
        Specification<Fine> spec = (root, q, cb) -> {
            List<Predicate> p = new ArrayList<>();
            if (!st.equals("ALL")) {
                try {
                    p.add(cb.equal(root.get("status"), FineStatus.valueOf(st)));
                } catch (IllegalArgumentException e) {
                    p.add(cb.equal(root.get("status"), FineStatus.UNPAID));
                }
            }
            if (memberId != null) p.add(cb.equal(root.get("member").get("id"), memberId));
            return cb.and(p.toArray(Predicate[]::new));
        };
        var result = fines.findAll(spec, PageRequest.of(Math.max(page, 0), UserService.clamp(size),
                Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"))));
        return PageDto.of(result, mapper::fine);
    }

    @Transactional(readOnly = true)
    public List<FineDto> mine(User user) {
        return fines.findByMemberIdOrderByCreatedAtDesc(user.getId()).stream().map(mapper::fine).toList();
    }

    @Transactional
    public FineDto create(FineRequest req, User staff) {
        User member = users.findById(req.memberId()).orElseThrow(() -> ApiException.notFound("Member"));
        Fine f = new Fine();
        f.setMember(member);
        f.setAmount(req.amount().setScale(2, RoundingMode.HALF_UP));
        f.setReason(req.reason());
        f.setStatus(FineStatus.UNPAID);
        f.setNote(UserService.blankToNull(req.note()));
        f.setCreatedAt(clock.instant());
        fines.save(f);
        String currency = settings.current().getCurrency();
        notifications.notify(member, NotificationType.FINE, "New charge on your account",
                "A charge of " + f.getAmount() + " " + currency + " was added"
                        + (f.getNote() == null ? "." : ": " + f.getNote()), "/account");
        activity.record(staff, "FINE_ADDED", "charged " + member.getFullName() + " " + f.getAmount() + " " + currency);
        return mapper.fine(f);
    }

    @Transactional
    public FineDto pay(Long id, User staff) {
        Fine f = requireUnpaid(id);
        f.setStatus(FineStatus.PAID);
        f.setResolvedAt(clock.instant());
        activity.record(staff, "FINE_PAID", "took a payment of " + f.getAmount() + " " + settings.current().getCurrency()
                + " from " + f.getMember().getFullName());
        return mapper.fine(f);
    }

    @Transactional
    public FineDto waive(Long id, String note, User staff) {
        Fine f = requireUnpaid(id);
        f.setStatus(FineStatus.WAIVED);
        f.setResolvedAt(clock.instant());
        if (note != null && !note.isBlank()) f.setNote(note.trim());
        activity.record(staff, "FINE_WAIVED", "waived a fine of " + f.getAmount() + " " + settings.current().getCurrency()
                + " for " + f.getMember().getFullName());
        return mapper.fine(f);
    }

    private Fine requireUnpaid(Long id) {
        Fine f = fines.findById(id).orElseThrow(() -> ApiException.notFound("Fine"));
        if (f.getStatus() != FineStatus.UNPAID) throw ApiException.conflict("This fine is already settled.");
        return f;
    }
}
