package com.shelfwise.service;

import com.shelfwise.config.AppProperties;
import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.web.dto.Dtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.util.*;

@Service
public class DashboardService {

    private final BookRepository books;
    private final CopyRepository copies;
    private final UserRepository users;
    private final LoanRepository loans;
    private final HoldRepository holds;
    private final FineRepository fines;
    private final ActivityRepository activities;
    private final BookService bookService;
    private final AppProperties props;
    private final Clock clock;

    public DashboardService(BookRepository books, CopyRepository copies, UserRepository users, LoanRepository loans,
                            HoldRepository holds, FineRepository fines, ActivityRepository activities,
                            BookService bookService, AppProperties props, Clock clock) {
        this.books = books;
        this.copies = copies;
        this.users = users;
        this.loans = loans;
        this.holds = holds;
        this.fines = fines;
        this.activities = activities;
        this.bookService = bookService;
        this.props = props;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public DashboardDto build() {
        Instant now = clock.instant();
        ZoneId zone = props.zone();
        LocalDate today = LocalDate.ofInstant(now, zone);
        Instant endOfToday = today.plusDays(1).atStartOfDay(zone).toInstant();

        Totals totals = new Totals(
                books.count(),
                copies.countByStatusNotIn(List.of(CopyStatus.LOST, CopyStatus.WITHDRAWN)),
                copies.countByStatus(CopyStatus.AVAILABLE),
                users.countByRole(Role.MEMBER),
                loans.countByStatus(LoanStatus.ACTIVE),
                loans.countByStatusAndDueAtBefore(LoanStatus.ACTIVE, now),
                loans.countByStatusAndDueAtBetween(LoanStatus.ACTIVE, now, endOfToday),
                holds.countByStatus(HoldStatus.WAITING),
                holds.countByStatus(HoldStatus.READY),
                fines.unpaidTotalAll());

        LocalDate first = today.minusDays(29);
        Instant since = first.atStartOfDay(zone).toInstant();
        Map<LocalDate, long[]> days = new TreeMap<>();
        for (LocalDate d = first; !d.isAfter(today); d = d.plusDays(1)) days.put(d, new long[2]);
        for (Loan l : loans.findByCheckedOutAtAfter(since)) {
            long[] c = days.get(LocalDate.ofInstant(l.getCheckedOutAt(), zone));
            if (c != null) c[0]++;
        }
        for (Loan l : loans.findByReturnedAtAfter(since)) {
            if (l.getStatus() != LoanStatus.RETURNED) continue;
            long[] c = days.get(LocalDate.ofInstant(l.getReturnedAt(), zone));
            if (c != null) c[1]++;
        }
        List<DayCount> byDay = days.entrySet().stream()
                .map(e -> new DayCount(e.getKey(), e.getValue()[0], e.getValue()[1])).toList();

        List<PopularBook> popular = new ArrayList<>();
        for (Object[] row : loans.popularSince(now.minus(Duration.ofDays(90)), PageRequest.of(0, 5))) {
            books.findById((Long) row[0]).ifPresent(b -> popular.add(
                    new PopularBook(b.getId(), b.getTitle(), b.getAuthors(), b.getCoverUrl(), ((Number) row[1]).longValue())));
        }

        List<ActivityDto> recent = activities.findTop15ByOrderByCreatedAtDescIdDesc().stream()
                .map(a -> new ActivityDto(a.getId(), a.getActorName(), a.getAction(), a.getDetails(), a.getCreatedAt()))
                .toList();

        return new DashboardDto(totals, byDay, popular, bookService.genres(), recent);
    }
}
