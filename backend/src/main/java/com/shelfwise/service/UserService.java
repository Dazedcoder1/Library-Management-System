package com.shelfwise.service;

import com.shelfwise.config.AppProperties;
import com.shelfwise.domain.*;
import com.shelfwise.repository.FineRepository;
import com.shelfwise.repository.LoanRepository;
import com.shelfwise.repository.UserRepository;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
public class UserService {

    private static final Logger log = LoggerFactory.getLogger(UserService.class);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository users;
    private final LoanRepository loans;
    private final FineRepository fines;
    private final PasswordEncoder encoder;
    private final DtoMapper mapper;
    private final ActivityService activity;
    private final Clock clock;

    public UserService(UserRepository users, LoanRepository loans, FineRepository fines, PasswordEncoder encoder,
                       DtoMapper mapper, ActivityService activity, Clock clock) {
        this.users = users;
        this.loans = loans;
        this.fines = fines;
        this.encoder = encoder;
        this.mapper = mapper;
        this.activity = activity;
        this.clock = clock;
    }

    /** Creates a user. Used by registration, the members page and the demo seeder. */
    @Transactional
    public User create(String fullName, String email, String phone, String password, Role role) {
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        if (users.existsByEmailIgnoreCase(normalized)) {
            throw ApiException.conflict("An account with this email already exists.");
        }
        User u = new User();
        u.setFullName(fullName.trim());
        u.setEmail(normalized);
        u.setPhone(blankToNull(phone));
        u.setPasswordHash(encoder.encode(password));
        u.setRole(role == null ? Role.MEMBER : role);
        u.setStatus(UserStatus.ACTIVE);
        u.setCardNumber(newCardNumber());
        u.setCreatedAt(clock.instant());
        return users.save(u);
    }

    private String newCardNumber() {
        for (int i = 0; i < 50; i++) {
            String card = "LIB-" + (100000 + RANDOM.nextInt(900000));
            if (!users.existsByCardNumber(card)) return card;
        }
        throw new IllegalStateException("Couldn't find a free library card number");
    }

    @Transactional(readOnly = true)
    public PageDto<UserDto> search(String q, Role role, UserStatus status, int page, int size) {
        Specification<User> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase(Locale.ROOT) + "%";
                p.add(cb.or(cb.like(cb.lower(root.get("fullName")), like), cb.like(cb.lower(root.get("email")), like),
                        cb.like(cb.lower(root.get("cardNumber")), like)));
            }
            if (role != null) p.add(cb.equal(root.get("role"), role));
            if (status != null) p.add(cb.equal(root.get("status"), status));
            return cb.and(p.toArray(Predicate[]::new));
        };
        var result = users.findAll(spec, PageRequest.of(Math.max(page, 0), clamp(size), Sort.by("fullName").ascending()));
        return PageDto.of(result, mapper::user);
    }

    @Transactional(readOnly = true)
    public User require(Long id) {
        return users.findById(id).orElseThrow(() -> ApiException.notFound("Member"));
    }

    @Transactional(readOnly = true)
    public UserDto get(Long id) {
        return mapper.user(require(id));
    }

    @Transactional(readOnly = true)
    public UserDto byCard(String card) {
        return mapper.user(users.findByCardNumberIgnoreCase(card.trim())
                .orElseThrow(() -> new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No member has this card number.")));
    }

    @Transactional
    public UserDto createByStaff(UserCreateRequest req, User actor) {
        Role role = req.role() == null ? Role.MEMBER : req.role();
        if (role != Role.MEMBER && actor.getRole() != Role.ADMIN) {
            throw ApiException.forbidden("Only an admin can create staff accounts.");
        }
        User u = create(req.fullName(), req.email(), req.phone(), req.password(), role);
        activity.record(actor, "MEMBER_CREATED", "added " + roleWord(role) + " " + u.getFullName());
        return mapper.user(u);
    }

    @Transactional
    public UserDto update(Long id, UserUpdateRequest req, User actor) {
        User u = require(id);
        if (req.role() != null && req.role() != u.getRole()) {
            if (actor.getRole() != Role.ADMIN) throw ApiException.forbidden("Only an admin can change roles.");
            if (u.getId().equals(actor.getId())) throw ApiException.conflict("You can't change your own role.");
            if (u.getRole() == Role.ADMIN && users.countByRole(Role.ADMIN) <= 1) {
                throw ApiException.conflict("The library needs at least one admin.");
            }
            u.setRole(req.role());
        }
        if (u.isStaff() && actor.getRole() != Role.ADMIN && !u.getId().equals(actor.getId())) {
            throw ApiException.forbidden("Only an admin can edit staff accounts.");
        }
        if (req.status() != u.getStatus()) {
            if (u.getId().equals(actor.getId())) throw ApiException.conflict("You can't suspend your own account.");
            u.setStatus(req.status());
            activity.record(actor, req.status() == UserStatus.SUSPENDED ? "MEMBER_SUSPENDED" : "MEMBER_REACTIVATED",
                    (req.status() == UserStatus.SUSPENDED ? "suspended " : "reactivated ") + u.getFullName());
        }
        u.setFullName(req.fullName().trim());
        u.setPhone(blankToNull(req.phone()));
        return mapper.user(u);
    }

    @Transactional
    public void delete(Long id, User actor) {
        User u = require(id);
        if (u.getId().equals(actor.getId())) throw ApiException.conflict("You can't delete your own account.");
        if (loans.existsByMemberIdAndStatus(id, LoanStatus.ACTIVE)) {
            throw ApiException.conflict("This member still has books on loan.");
        }
        if (fines.existsByMemberIdAndStatus(id, FineStatus.UNPAID)) {
            throw ApiException.conflict("This member has unpaid fines.");
        }
        if (!loans.findByMemberIdAndStatusNotOrderByCheckedOutAtDesc(id, LoanStatus.ACTIVE).isEmpty()
                || !fines.findByMemberIdOrderByCreatedAtDesc(id).isEmpty()) {
            // Keep lending history intact: suspend instead of deleting rows that other records point to.
            throw ApiException.conflict("This member has lending history. Suspend the account instead.");
        }
        users.delete(u);
        activity.record(actor, "MEMBER_DELETED", "deleted the account of " + u.getFullName());
    }

    /** Makes sure the library always has an admin to sign in with. */
    @Transactional
    public void ensureAdmin(AppProperties props) {
        if (users.count() > 0) return;
        String password = blankToNull(props.adminPassword());
        if (password == null && props.seedDemo()) password = DEMO_ADMIN_PASSWORD;
        if (password == null) {
            log.info("No admin account yet. Open the site to create one on the setup page.");
            return;
        }
        create("Library Admin", props.adminEmail(), null, password, Role.ADMIN);
        log.info("Created the first admin account: {}", props.adminEmail());
    }

    /** The demo library's admin password, used only when app.seed-demo is on and no password is set. */
    public static final String DEMO_ADMIN_PASSWORD = "admin123";

    /** Whether the library still needs its first admin account. */
    @Transactional(readOnly = true)
    public boolean needsSetup() {
        return users.count() == 0;
    }

    private static String roleWord(Role role) {
        return switch (role) {
            case ADMIN -> "admin";
            case LIBRARIAN -> "librarian";
            case MEMBER -> "member";
        };
    }

    static int clamp(int size) {
        return Math.min(Math.max(size, 1), 100);
    }

    static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
