package com.shelfwise.config;

import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.service.BookService;
import com.shelfwise.service.NotificationService;
import com.shelfwise.service.UserService;
import com.shelfwise.web.dto.Dtos.BookRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Creates the first admin account on an empty database and, when app.seed-demo is on, a realistic demo
 * library: books, copies, members, a month of lending history, holds, reviews and fines.
 */
@Component
public class DataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final AppProperties props;
    private final UserService userService;
    private final BookService bookService;
    private final NotificationService notifications;
    private final UserRepository users;
    private final BookRepository books;
    private final CopyRepository copies;
    private final LoanRepository loans;
    private final HoldRepository holds;
    private final FineRepository fines;
    private final ReviewRepository reviews;
    private final ActivityRepository activities;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final ReadingProgressRepository progress;
    private final FavoriteRepository favorites;

    public DataSeeder(AppProperties props, UserService userService, BookService bookService,
                      NotificationService notifications, UserRepository users, BookRepository books,
                      CopyRepository copies, LoanRepository loans, HoldRepository holds, FineRepository fines,
                      ReviewRepository reviews, ActivityRepository activities, TransactionTemplate tx, Clock clock,
                      ReadingProgressRepository progress, FavoriteRepository favorites) {
        this.progress = progress;
        this.favorites = favorites;
        this.props = props;
        this.userService = userService;
        this.bookService = bookService;
        this.notifications = notifications;
        this.users = users;
        this.books = books;
        this.copies = copies;
        this.loans = loans;
        this.holds = holds;
        this.fines = fines;
        this.reviews = reviews;
        this.activities = activities;
        this.tx = tx;
        this.clock = clock;
    }

    @Override
    public void run(ApplicationArguments args) {
        boolean empty = users.count() == 0;
        userService.ensureAdmin(props);
        if (props.seedDemo() && empty && books.count() == 0) {
            tx.executeWithoutResult(status -> seedDemo());
            log.info("Seeded the demo library. Sign in as admin@library.local / admin123, "
                    + "librarian@library.local / librarian123 or member@library.local / member123.");
        } else if (!props.seedDemo() && props.seedFreeBooks() && books.count() == 0) {
            tx.executeWithoutResult(status -> seedFreeBooks());
        }
    }

    /**
     * Starts a real library with the bundled free Project Gutenberg books as online editions: no paper copies,
     * no sample members or loans. Every one of them opens in the reader.
     */
    private void seedFreeBooks() {
        List<GutenbergCatalogue.Entry> entries = GutenbergCatalogue.load();
        for (GutenbergCatalogue.Entry e : entries) {
            bookService.create(new BookRequest(null, e.title(), e.subtitle(), e.authors(), "Project Gutenberg", null,
                    e.genre(), "English", null, e.description(), e.coverUrl(), e.tags(), 0, null, e.readUrl()), null);
        }
        if (!entries.isEmpty()) log.info("Added {} free books to read online.", entries.size());
    }

    private record SeedBook(String isbn, String title, String authors, String genre, int year, String publisher,
                            int pages, String language, String tags, String description) {}

    /** Sample books that are in the public domain, with their free Project Gutenberg editions. */
    private static final Map<String, String> FREE_EDITIONS = Map.of(
            "Pride and Prejudice", "https://www.gutenberg.org/ebooks/1342",
            "The Great Gatsby", "https://www.gutenberg.org/ebooks/64317");

    private static final List<SeedBook> CATALOGUE = List.of(
            new SeedBook("9780441172719", "Dune", "Frank Herbert", "Science Fiction", 1965, "Ace", 896, "English", "classic;space;politics", "A young heir is thrown into the deadly politics of the desert planet Arrakis, the only source of the most valuable substance in the universe."),
            new SeedBook("9780593135204", "Project Hail Mary", "Andy Weir", "Science Fiction", 2021, "Ballantine Books", 496, "English", "space;science;humour", "A lone astronaut wakes up with no memory and a mission to save Earth from a dimming sun."),
            new SeedBook("9780553418026", "The Martian", "Andy Weir", "Science Fiction", 2014, "Crown", 384, "English", "space;survival", "Stranded on Mars, an astronaut has to science his way back home."),
            new SeedBook("9780345391803", "The Hitchhiker's Guide to the Galaxy", "Douglas Adams", "Science Fiction", 1979, "Del Rey", 224, "English", "humour;classic", "Seconds before Earth is demolished, Arthur Dent is swept off the planet by a researcher for a galactic guidebook."),
            new SeedBook("9780547928227", "The Hobbit", "J.R.R. Tolkien", "Fantasy", 1937, "Houghton Mifflin Harcourt", 300, "English", "classic;adventure", "Bilbo Baggins is pulled from his comfortable hole into a quest for a dragon's treasure."),
            new SeedBook("9780590353427", "Harry Potter and the Sorcerer's Stone", "J.K. Rowling", "Fantasy", 1997, "Scholastic", 309, "English", "magic;school", "An orphan learns on his eleventh birthday that he is a wizard."),
            new SeedBook("9780756404741", "The Name of the Wind", "Patrick Rothfuss", "Fantasy", 2007, "DAW", 662, "English", "magic;epic", "Kvothe tells the true story of how he became the most notorious wizard of his age."),
            new SeedBook("9780451524935", "1984", "George Orwell", "Classics", 1949, "Signet Classic", 328, "English", "dystopia;politics", "Winston Smith struggles to keep his mind his own under the all-seeing Party."),
            new SeedBook("9780060850524", "Brave New World", "Aldous Huxley", "Classics", 1932, "Harper Perennial", 288, "English", "dystopia", "A society built on comfort and control, and the few who question it."),
            new SeedBook("9780061120084", "To Kill a Mockingbird", "Harper Lee", "Classics", 1960, "Harper Perennial", 336, "English", "justice;coming of age", "Scout Finch watches her father defend a man wrongly accused in a small Alabama town."),
            new SeedBook("9780141439518", "Pride and Prejudice", "Jane Austen", "Classics", 1813, "Penguin Classics", 480, "English", "romance", "Elizabeth Bennet and Mr Darcy misjudge each other, and slowly learn better."),
            new SeedBook("9780743273565", "The Great Gatsby", "F. Scott Fitzgerald", "Classics", 1925, "Scribner", 180, "English", "jazz age", "A mysterious millionaire throws lavish parties to win back a lost love."),
            new SeedBook("9780316769488", "The Catcher in the Rye", "J.D. Salinger", "Classics", 1951, "Little, Brown", 277, "English", "coming of age", "Holden Caulfield wanders New York for three days after leaving school."),
            new SeedBook("9780812979657", "The God of Small Things", "Arundhati Roy", "Fiction", 1997, "Random House", 333, "English", "india;family;booker prize", "Twins in Kerala live through a childhood shaped by family secrets and forbidden love."),
            new SeedBook("9780812976533", "Midnight's Children", "Salman Rushdie", "Fiction", 1981, "Random House", 536, "English", "india;magical realism;booker prize", "Born at the stroke of India's independence, Saleem Sinai is linked to every child born in that hour."),
            new SeedBook("9781416562603", "The White Tiger", "Aravind Adiga", "Fiction", 2008, "Free Press", 304, "English", "india;booker prize", "A driver from a poor village tells how he became an entrepreneur in Bangalore."),
            new SeedBook("9780062315007", "The Alchemist", "Paulo Coelho", "Fiction", 1988, "HarperOne", 208, "English", "journey;philosophy", "A shepherd boy travels from Spain to Egypt in search of treasure and his personal legend."),
            new SeedBook(null, "Godaan", "Munshi Premchand", "Classics", 1936, "Saraswati Press", 330, "Hindi", "india;village life", "A poor farmer's lifelong wish to own a cow, and the society that stands in his way."),
            new SeedBook("9788173711466", "Wings of Fire", "A.P.J. Abdul Kalam, Arun Tiwari", "Biography", 1999, "Universities Press", 196, "English", "india;science;inspiration", "The autobiography of the missile scientist who became India's President."),
            new SeedBook("9781451648539", "Steve Jobs", "Walter Isaacson", "Biography", 2011, "Simon & Schuster", 656, "English", "technology;leadership", "The life of Apple's co-founder, based on more than forty interviews with him."),
            new SeedBook("9781524763138", "Becoming", "Michelle Obama", "Biography", 2018, "Crown", 448, "English", "memoir", "The former First Lady on her childhood in Chicago, her work and her years in the White House."),
            new SeedBook("9780399590504", "Educated", "Tara Westover", "Biography", 2018, "Random House", 352, "English", "memoir;education", "Raised without school in rural Idaho, a woman teaches herself enough to reach Cambridge."),
            new SeedBook("9780062316097", "Sapiens", "Yuval Noah Harari", "History", 2015, "Harper", 464, "English", "humanity;anthropology", "How one species of ape came to rule the world."),
            new SeedBook("9780553380163", "A Brief History of Time", "Stephen Hawking", "Science", 1988, "Bantam", 212, "English", "physics;cosmology", "Black holes, the big bang and the nature of time, explained for everyone."),
            new SeedBook("9780374533557", "Thinking, Fast and Slow", "Daniel Kahneman", "Science", 2011, "Farrar, Straus and Giroux", 499, "English", "psychology;decision making", "The two systems that drive the way we think, and the mistakes they make."),
            new SeedBook("9780735211292", "Atomic Habits", "James Clear", "Self-Help", 2018, "Avery", 320, "English", "habits;productivity", "Small changes, compounded, and a practical system for building good habits."),
            new SeedBook("9781455586691", "Deep Work", "Cal Newport", "Self-Help", 2016, "Grand Central", 296, "English", "focus;productivity", "Rules for focused success in a distracted world."),
            new SeedBook("9780857197689", "The Psychology of Money", "Morgan Housel", "Business", 2020, "Harriman House", 256, "English", "finance;behaviour", "Short stories about how people think about money, and how to think about it better."),
            new SeedBook("9780307887894", "The Lean Startup", "Eric Ries", "Business", 2011, "Crown Business", 336, "English", "startups;product", "Build, measure, learn: a method for building companies under uncertainty."),
            new SeedBook("9780132350884", "Clean Code", "Robert C. Martin", "Technology", 2008, "Prentice Hall", 464, "English", "programming;craftsmanship", "A handbook of agile software craftsmanship."),
            new SeedBook("9780135957059", "The Pragmatic Programmer", "David Thomas, Andrew Hunt", "Technology", 2019, "Addison-Wesley", 352, "English", "programming;career", "Your journey to mastery, 20th anniversary edition."),
            new SeedBook("9781449373320", "Designing Data-Intensive Applications", "Martin Kleppmann", "Technology", 2017, "O'Reilly Media", 616, "English", "databases;distributed systems", "The big ideas behind reliable, scalable and maintainable systems."),
            new SeedBook("9780262033848", "Introduction to Algorithms", "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein", "Technology", 2009, "MIT Press", 1312, "English", "algorithms;computer science", "The standard reference on algorithms, third edition.")
    );

    private static final String[][] MEMBERS = {
            {"Aarav Sharma", "aarav.sharma@example.com"}, {"Diya Patel", "diya.patel@example.com"},
            {"Kabir Mehta", "kabir.mehta@example.com"}, {"Ananya Iyer", "ananya.iyer@example.com"},
            {"Rohan Gupta", "rohan.gupta@example.com"}, {"Meera Nair", "meera.nair@example.com"},
            {"Ishaan Khan", "ishaan.khan@example.com"}, {"Sara Thomas", "sara.thomas@example.com"},
            {"Vihaan Reddy", "vihaan.reddy@example.com"}, {"Asha Verma", "asha.verma@example.com"}
    };

    private void seedDemo() {
        Random rnd = new Random(42);
        Instant now = clock.instant();

        User librarian = userService.create("Priya Librarian", "librarian@library.local", "+91 98765 43210", "librarian123", Role.LIBRARIAN);
        User demoMember = userService.create("Riya Kapoor", "member@library.local", "+91 99887 76655", "member123", Role.MEMBER);
        List<User> members = new ArrayList<>(List.of(demoMember));
        for (String[] m : MEMBERS) members.add(userService.create(m[0], m[1], null, "member123", Role.MEMBER));
        for (User u : users.findAll()) u.setCreatedAt(now.minus(Duration.ofDays(60 + rnd.nextInt(300))));

        String[] shelves = {"A1", "A2", "B1", "B2", "C1", "C2", "D1"};
        List<Book> catalogue = new ArrayList<>();
        for (SeedBook s : CATALOGUE) {
            String cover = s.isbn() == null ? null : "https://covers.openlibrary.org/b/isbn/" + s.isbn() + "-L.jpg?default=false";
            BookRequest req = new BookRequest(s.isbn(), s.title(), null, s.authors(), s.publisher(), s.year(), s.genre(),
                    s.language(), s.pages(), s.description(), cover, Arrays.asList(s.tags().split(";")),
                    1 + rnd.nextInt(3), shelves[rnd.nextInt(shelves.length)] + "-" + (1 + rnd.nextInt(9)), FREE_EDITIONS.get(s.title()));
            Book b = bookService.create(req, null);
            Instant added = now.minus(Duration.ofDays(40 + rnd.nextInt(200)));
            b.setCreatedAt(added);
            b.setUpdatedAt(added);
            catalogue.add(b);
        }
        // Newest arrivals for the "recently added" sort.
        catalogue.get(1).setCreatedAt(now.minus(Duration.ofDays(2)));
        catalogue.get(31).setCreatedAt(now.minus(Duration.ofDays(5)));

        Map<Long, List<Copy>> copiesByBook = new HashMap<>();
        for (Book b : catalogue) copiesByBook.put(b.getId(), new ArrayList<>(copies.findByBookIdOrderByIdAsc(b.getId())));

        // A month of finished loans for the charts and popularity.
        List<Activity> log = new ArrayList<>();
        for (int i = 0; i < 70; i++) {
            Book b = catalogue.get(weightedIndex(rnd, catalogue.size()));
            Copy c = copiesByBook.get(b.getId()).getFirst();
            User m = members.get(rnd.nextInt(members.size()));
            Instant out = now.minus(Duration.ofDays(3 + rnd.nextInt(40))).minus(Duration.ofHours(rnd.nextInt(10)));
            Instant back = out.plus(Duration.ofDays(2 + rnd.nextInt(12))).plus(Duration.ofHours(rnd.nextInt(8)));
            if (back.isAfter(now)) back = now.minus(Duration.ofHours(2));
            Loan l = loan(c, m, out, out.plus(Duration.ofDays(14)), back, LoanStatus.RETURNED);
            l.setDueSoonNotified(true);
            b.setLoanCount(b.getLoanCount() + 1);
            if (back.isAfter(now.minus(Duration.ofDays(3)))) {
                log.add(new Activity(librarian.getId(), librarian.getFullName(), "RETURN",
                        "checked in " + b.getTitle() + " from " + m.getFullName(), back));
            }
        }

        // Current loans: most on time, two overdue, one due tomorrow for the demo member.
        int[][] active = {{0, 0, 5}, {4, 0, 9}, {23, 0, -4}, {7, 1, 3}, {25, 2, 11}, {29, 3, -9}, {19, 4, 6},
                {13, 5, 12}, {16, 6, 2}, {2, 7, 8}, {26, 8, 10}, {31, 9, 13}};
        for (int[] a : active) {
            Book b = catalogue.get(a[0]);
            Copy c = copiesByBook.get(b.getId()).stream().filter(x -> x.getStatus() == CopyStatus.AVAILABLE)
                    .findFirst().orElse(null);
            if (c == null) continue;
            User m = members.get(a[1]);
            Instant due = now.plus(Duration.ofDays(a[2])).plus(Duration.ofHours(3));
            if (a[0] == 0) due = now.plus(Duration.ofHours(30));
            Instant out = due.minus(Duration.ofDays(14));
            Loan l = loan(c, m, out, due, null, LoanStatus.ACTIVE);
            c.setStatus(CopyStatus.ON_LOAN);
            b.setLoanCount(b.getLoanCount() + 1);
            if (a[2] < 0) l.setOverdueNotified(true);
            if (out.isAfter(now.minus(Duration.ofDays(4)))) {
                log.add(new Activity(librarian.getId(), librarian.getFullName(), "CHECKOUT",
                        "checked out " + b.getTitle() + " to " + m.getFullName(), out));
            }
        }

        // Make every copy of one popular book busy so it has a hold queue.
        Book busy = catalogue.get(1);
        int memberIdx = 5;
        for (Copy c : copiesByBook.get(busy.getId())) {
            if (c.getStatus() != CopyStatus.AVAILABLE) continue;
            User m = members.get(memberIdx++);
            Instant out = now.minus(Duration.ofDays(4));
            loan(c, m, out, out.plus(Duration.ofDays(14)), null, LoanStatus.ACTIVE);
            c.setStatus(CopyStatus.ON_LOAN);
            busy.setLoanCount(busy.getLoanCount() + 1);
        }
        hold(busy, members.get(0), now.minus(Duration.ofDays(2)));
        hold(busy, members.get(2), now.minus(Duration.ofDays(1)));

        // A hold that's ready at the desk for the demo member.
        Book ready = catalogue.get(5);
        copiesByBook.get(ready.getId()).stream().filter(x -> x.getStatus() == CopyStatus.AVAILABLE).findFirst().ifPresent(c -> {
            Hold h = hold(ready, demoMember, now.minus(Duration.ofDays(3)));
            c.setStatus(CopyStatus.ON_HOLD_SHELF);
            h.setCopy(c);
            h.setStatus(HoldStatus.READY);
            h.setReadyAt(now.minus(Duration.ofHours(20)));
            h.setExpiresAt(now.minus(Duration.ofHours(20)).plus(Duration.ofDays(3)));
            notifications.notify(demoMember, NotificationType.HOLD_READY, "Ready to collect: " + ready.getTitle(),
                    "Your hold is waiting at the desk for 3 days.", "/books/" + ready.getId());
        });
        notifications.notify(demoMember, NotificationType.DUE_SOON, "Due soon: " + catalogue.getFirst().getTitle(),
                "Please return or renew it in the next two days.", "/account");

        // Fines: one unpaid, one paid, one waived.
        fine(members.get(3), new BigDecimal("45.00"), FineStatus.UNPAID, "9 days late", now.minus(Duration.ofDays(6)));
        fine(members.get(1), new BigDecimal("20.00"), FineStatus.PAID, "4 days late", now.minus(Duration.ofDays(12)));
        fine(members.get(6), new BigDecimal("10.00"), FineStatus.WAIVED, "Returned during the holidays", now.minus(Duration.ofDays(20)));

        // Reviews.
        String[] comments = {"Couldn't put it down.", "A classic for a reason.", "Slow start, brilliant ending.",
                "Recommended it to all my friends.", "Useful and easy to read.", null, "Good, not great.", null};
        for (Book b : catalogue) {
            int count = rnd.nextInt(4);
            Collections.shuffle(members, rnd);
            for (int i = 0; i < count; i++) {
                Review r = new Review();
                r.setBook(b);
                r.setMember(members.get(i));
                r.setRating(3 + rnd.nextInt(3));
                r.setComment(comments[rnd.nextInt(comments.length)]);
                r.setCreatedAt(now.minus(Duration.ofDays(1 + rnd.nextInt(60))));
                reviews.save(r);
                b.setRatingAvg((b.getRatingAvg() * b.getRatingCount() + r.getRating()) / (b.getRatingCount() + 1));
                b.setRatingCount(b.getRatingCount() + 1);
            }
        }

        log.sort(Comparator.comparing(Activity::getCreatedAt));
        activities.saveAll(log);

        List<Book> free = seedGutenberg(rnd, now, shelves);
        seedReading(rnd, now, members, free);
    }

    /** Adds the bundled Project Gutenberg books, each with one to three copies and a link to read it free. */
    private List<Book> seedGutenberg(Random rnd, Instant now, String[] shelves) {
        List<GutenbergCatalogue.Entry> entries = GutenbergCatalogue.load();
        List<Book> added = new ArrayList<>();
        Map<Book, Integer> downloads = new HashMap<>();
        for (GutenbergCatalogue.Entry e : entries) {
            BookRequest req = new BookRequest(null, e.title(), e.subtitle(), e.authors(), "Project Gutenberg", null,
                    e.genre(), "English", null, e.description(), e.coverUrl(), e.tags(), 1 + rnd.nextInt(3),
                    shelves[rnd.nextInt(shelves.length)] + "-" + (1 + rnd.nextInt(9)), e.readUrl());
            Book b = bookService.create(req, null);
            Instant at = now.minus(Duration.ofDays(250 + rnd.nextInt(400)));
            b.setCreatedAt(at);
            b.setUpdatedAt(at);
            added.add(b);
            downloads.put(b, e.downloads());
        }
        added.sort(Comparator.comparing((Book b) -> downloads.get(b)).reversed());
        if (!entries.isEmpty()) log.info("Added {} free books from Project Gutenberg.", entries.size());
        return added;
    }

    /** Gives each demo member a few books in progress, a few finished and a few saved, so the reader has history. */
    private void seedReading(Random rnd, Instant now, List<User> members, List<Book> free) {
        if (free.isEmpty()) return;
        List<Book> popular = free.subList(0, Math.min(free.size(), 120));
        for (User m : members) {
            List<Book> picks = new ArrayList<>(popular);
            Collections.shuffle(picks, rnd);
            int reading = 2 + rnd.nextInt(3);
            for (int i = 0; i < reading + 3 && i < picks.size(); i++) {
                Book b = picks.get(i);
                if (i < reading) {
                    ReadingProgress p = new ReadingProgress();
                    p.setUser(m);
                    p.setBook(b);
                    boolean done = rnd.nextInt(3) == 0;
                    double pct = done ? 100 : 3 + rnd.nextInt(90);
                    Instant started = now.minus(Duration.ofDays(5 + rnd.nextInt(80)));
                    Instant updated = now.minus(Duration.ofHours(1 + rnd.nextInt(24 * 4)));
                    p.setPosition(0);
                    p.setPercent(BigDecimal.valueOf(pct).setScale(2));
                    p.setStartedAt(started);
                    p.setUpdatedAt(updated);
                    if (done) p.setFinishedAt(updated);
                    progress.save(p);
                } else {
                    favorites.save(new Favorite(m.getId(), b.getId(), now.minus(Duration.ofDays(rnd.nextInt(30)))));
                }
            }
        }
    }

    /** Skews borrowing towards the first books in the list so the popularity chart has a shape. */
    private static int weightedIndex(Random rnd, int size) {
        double x = rnd.nextDouble();
        return Math.min(size - 1, (int) (x * x * size));
    }

    private Loan loan(Copy c, User m, Instant out, Instant due, Instant returned, LoanStatus status) {
        Loan l = new Loan();
        l.setCopy(c);
        l.setMember(m);
        l.setCheckedOutAt(out);
        l.setDueAt(due);
        l.setReturnedAt(returned);
        l.setStatus(status);
        return loans.save(l);
    }

    private Hold hold(Book b, User m, Instant placed) {
        Hold h = new Hold();
        h.setBook(b);
        h.setMember(m);
        h.setStatus(HoldStatus.WAITING);
        h.setPlacedAt(placed);
        return holds.save(h);
    }

    private void fine(User m, BigDecimal amount, FineStatus status, String note, Instant created) {
        Fine f = new Fine();
        f.setMember(m);
        f.setAmount(amount);
        f.setReason(FineReason.OVERDUE);
        f.setStatus(status);
        f.setNote(note);
        f.setCreatedAt(created);
        if (status != FineStatus.UNPAID) f.setResolvedAt(created.plus(Duration.ofDays(1)));
        fines.save(f);
    }
}
