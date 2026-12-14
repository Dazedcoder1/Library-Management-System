package com.shelfwise.web.dto;

import com.shelfwise.domain.*;
import jakarta.validation.constraints.*;
import org.springframework.data.domain.Page;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.function.Function;

/** Request and response bodies for the REST API. See docs/API.md. */
public final class Dtos {
    private Dtos() {}

    // ---- common ----

    public record PageDto<T>(List<T> content, int page, int size, long totalElements, int totalPages) {
        public static <E, T> PageDto<T> of(Page<E> page, Function<E, T> mapper) {
            return new PageDto<>(page.getContent().stream().map(mapper).toList(), page.getNumber(), page.getSize(),
                    page.getTotalElements(), page.getTotalPages());
        }
    }

    public record CountDto(long count) {}

    // ---- auth & users ----

    public record UserDto(Long id, String email, String fullName, String phone, Role role, String cardNumber,
                          UserStatus status, Instant createdAt, long activeLoans, long overdueLoans,
                          BigDecimal outstandingFines) {}

    public record AuthResponse(String token, Instant expiresAt, UserDto user) {}

    public record LoginRequest(@NotBlank(message = "Enter your email") @Email(message = "Enter a valid email") String email,
                               @NotBlank(message = "Enter your password") String password) {}

    public record RegisterRequest(
            @NotBlank(message = "Enter your name") @Size(max = 120) String fullName,
            @NotBlank(message = "Enter your email") @Email(message = "Enter a valid email") @Size(max = 255) String email,
            @NotBlank(message = "Choose a password") @Size(min = 8, max = 100, message = "Use at least 8 characters") String password,
            @Size(max = 30) String phone) {}

    public record SetupRequest(
            @NotBlank(message = "Enter your name") @Size(max = 120) String fullName,
            @NotBlank(message = "Enter your email") @Email(message = "Enter a valid email") @Size(max = 255) String email,
            @NotBlank(message = "Choose a password") @Size(min = 8, max = 100, message = "Use at least 8 characters") String password,
            @Size(max = 120) String libraryName) {}

    /** needsSetup: no accounts yet, so the setup page creates the first admin. demoAccounts: the sample sign-ins exist. */
    public record SetupStatus(boolean needsSetup, boolean demoAccounts) {}

    public record ProfileRequest(@NotBlank(message = "Enter your name") @Size(max = 120) String fullName,
                                 @Size(max = 30) String phone) {}

    public record PasswordChangeRequest(@NotBlank(message = "Enter your current password") String currentPassword,
                                        @NotBlank @Size(min = 8, max = 100, message = "Use at least 8 characters") String newPassword) {}

    public record UserCreateRequest(
            @NotBlank(message = "Enter a name") @Size(max = 120) String fullName,
            @NotBlank(message = "Enter an email") @Email(message = "Enter a valid email") @Size(max = 255) String email,
            @Size(max = 30) String phone,
            @NotBlank(message = "Set a password") @Size(min = 8, max = 100, message = "Use at least 8 characters") String password,
            Role role) {}

    public record UserUpdateRequest(@NotBlank(message = "Enter a name") @Size(max = 120) String fullName,
                                    @Size(max = 30) String phone,
                                    @NotNull(message = "Choose a status") UserStatus status,
                                    Role role) {}

    // ---- catalogue ----

    public record BookSummary(Long id, String isbn, String title, String subtitle, String authors, String genre,
                              String language, Integer publishedYear, String coverUrl, long totalCopies,
                              long availableCopies, double averageRating, int ratingCount,
                              /* A free edition the reader can open (a Project Gutenberg book). */ boolean freeOnline) {}

    public record BookDetail(Long id, String isbn, String title, String subtitle, String authors, String genre,
                             String language, Integer publishedYear, String coverUrl, long totalCopies,
                             long availableCopies, double averageRating, int ratingCount,
                             String publisher, Integer pages, String description, List<String> tags, Instant createdAt,
                             List<CopyDto> copies, long holdQueueLength, HoldDto myHold, LoanDto myLoan,
                             ReviewDto myReview, String readUrl, boolean readable, boolean favorite,
                             Double myProgress, BookFileDto file) {}

    /** A file staff uploaded for a book, such as a PDF or EPUB. */
    public record BookFileDto(String name, String type, Long size) {}

    /** A short-lived address that downloads a book's file. */
    public record FileLink(String url, String name, String type, Long size, Instant expiresAt) {}

    /** Where uploaded files are kept, for the admin portal. */
    public record StorageStatus(String kind, String location, long bookFiles, long uploadedCovers) {}

    public record BookRequest(
            @Size(max = 20, message = "ISBN is too long") String isbn,
            @NotBlank(message = "Enter a title") @Size(max = 255) String title,
            @Size(max = 255) String subtitle,
            @NotBlank(message = "Enter at least one author") @Size(max = 500) String authors,
            @Size(max = 255) String publisher,
            @Min(value = 0, message = "Enter a valid year") @Max(value = 2100, message = "Enter a valid year") Integer publishedYear,
            @Size(max = 60) String genre,
            @Size(max = 40) String language,
            @Min(value = 1, message = "Pages must be positive") @Max(100000) Integer pages,
            @Size(max = 4000, message = "Keep the description under 4000 characters") String description,
            @Size(max = 500) String coverUrl,
            List<@Size(max = 40) String> tags,
            @Min(value = 0, message = "Copies can't be negative") @Max(value = 50, message = "Add at most 50 copies at once") Integer copies,
            @Size(max = 60) String shelfLocation,
            @Size(max = 500) @Pattern(regexp = "^(https?://.*)?$", message = "Enter a web address that starts with http:// or https://") String readUrl) {}

    public record CopyDto(Long id, String barcode, CopyStatus status, String shelfLocation, Instant acquiredAt,
                          Instant dueAt) {}

    public record CopiesRequest(@NotNull @Min(value = 1, message = "Add at least one copy") @Max(value = 50, message = "Add at most 50 copies at once") Integer count,
                                @Size(max = 60) String shelfLocation) {}

    public record CopyUpdateRequest(CopyStatus status, @Size(max = 60) String shelfLocation) {}

    public record GenreCount(String genre, long count) {}

    public record ReviewDto(Long id, Long bookId, int rating, String comment, String memberName, Instant createdAt,
                            boolean mine) {}

    public record ReviewRequest(@NotNull(message = "Pick a rating") @Min(value = 1, message = "Pick 1 to 5 stars") @Max(value = 5, message = "Pick 1 to 5 stars") Integer rating,
                                @Size(max = 2000, message = "Keep the review under 2000 characters") String comment) {}

    public record ImportResult(int imported, int skipped, List<String> errors) {}

    // ---- circulation ----

    public record LoanDto(Long id, Long bookId, String bookTitle, String bookAuthors, String coverUrl, Long copyId,
                          String barcode, Long memberId, String memberName, String memberCard, Instant checkedOutAt,
                          Instant dueAt, Instant returnedAt, int renewals, int maxRenewals, LoanStatus status,
                          boolean overdue, long daysOverdue, BigDecimal accruedFine, boolean canRenew) {}

    public record CheckoutRequest(Long memberId, @Size(max = 20) String cardNumber,
                                  @NotBlank(message = "Scan or type a barcode") @Size(max = 30) String barcode) {}

    public record BarcodeRequest(@NotBlank(message = "Scan or type a barcode") @Size(max = 30) String barcode) {}

    public record HoldReady(Long holdId, String memberName) {}

    public record ReturnResult(LoanDto loan, FineDto fine, HoldReady holdReadyFor) {}

    public record HoldDto(Long id, Long bookId, String bookTitle, String bookAuthors, String coverUrl, Long memberId,
                          String memberName, String memberCard, HoldStatus status, Instant placedAt, Instant readyAt,
                          Instant expiresAt, long position, String copyBarcode) {}

    public record HoldRequest(@NotNull(message = "Choose a book") Long bookId, Long memberId) {}

    public record FineDto(Long id, Long memberId, String memberName, Long loanId, String bookTitle, BigDecimal amount,
                          FineReason reason, FineStatus status, String note, Instant createdAt, Instant resolvedAt) {}

    public record FineRequest(@NotNull(message = "Choose a member") Long memberId,
                              @NotNull(message = "Enter an amount") @DecimalMin(value = "0.01", message = "Enter an amount above zero") @Digits(integer = 8, fraction = 2) BigDecimal amount,
                              @NotNull(message = "Choose a reason") FineReason reason,
                              @Size(max = 500) String note) {}

    public record NoteRequest(@Size(max = 500) String note) {}

    public record MeSummary(long activeLoans, long overdueLoans, long holdsReady, long holdsWaiting,
                            BigDecimal outstandingFines, long dueSoon) {}

    // ---- notifications, dashboard, settings ----

    public record NotificationDto(Long id, NotificationType type, String title, String message, String link,
                                  boolean read, Instant createdAt) {}

    public record Totals(long titles, long copies, long availableCopies, long members, long activeLoans,
                         long overdueLoans, long dueToday, long holdsWaiting, long holdsReady,
                         BigDecimal outstandingFines) {}

    public record DayCount(LocalDate date, long checkouts, long returns) {}

    public record PopularBook(Long bookId, String title, String authors, String coverUrl, long loans) {}

    public record ActivityDto(Long id, String actorName, String action, String details, Instant createdAt) {}

    public record DashboardDto(Totals totals, List<DayCount> loansByDay, List<PopularBook> popularBooks,
                               List<GenreCount> genreBreakdown, List<ActivityDto> recentActivity) {}

    public record SettingsDto(
            @NotBlank(message = "Enter the library's name") @Size(max = 120) String libraryName,
            @NotBlank @Pattern(regexp = "[A-Z]{3}", message = "Use a 3-letter currency code, like INR") String currency,
            @NotNull @Min(value = 1, message = "At least 1 day") @Max(365) Integer loanDays,
            @NotNull @Min(value = 1, message = "At least 1 day") @Max(365) Integer renewalDays,
            @NotNull @Min(value = 0, message = "Can't be negative") @Max(20) Integer maxRenewals,
            @NotNull @Min(value = 1, message = "At least 1") @Max(100) Integer maxActiveLoans,
            @NotNull @DecimalMin(value = "0", message = "Can't be negative") @Digits(integer = 8, fraction = 2) BigDecimal finePerDay,
            @NotNull @DecimalMin(value = "0", message = "Can't be negative") @Digits(integer = 8, fraction = 2) BigDecimal maxFinePerLoan,
            @NotNull @DecimalMin(value = "0", message = "Can't be negative") @Digits(integer = 8, fraction = 2) BigDecimal lostItemFee,
            @NotNull @Min(value = 1, message = "At least 1 day") @Max(60) Integer holdPickupDays,
            @NotNull @DecimalMin(value = "0", message = "Can't be negative") @Digits(integer = 8, fraction = 2) BigDecimal fineBlockThreshold,
            @Size(max = 500, message = "Keep the announcement under 500 characters") String announcement,
            Boolean allowRegistration,
            Boolean readerEnabled) {}

    // ---- reading ----

    public record ChapterDto(String title, int offset) {}

    public record BookTextDto(Long bookId, String title, String authors, String text, List<ChapterDto> chapters,
                              String sourceUrl) {}

    public record ProgressRequest(@NotNull @Min(0) Integer position,
                                  @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal percent) {}

    public record ReadingDto(Long bookId, String title, String authors, String coverUrl, String genre, int position,
                             double percent, Instant startedAt, Instant updatedAt, Instant finishedAt) {}

    public record ReadingStats(Integer readingGoal, long finishedThisYear, long finishedTotal, long inProgress,
                               long saved) {}

    public record GoalRequest(@Min(value = 1, message = "Pick at least 1 book") @Max(value = 1000, message = "Pick at most 1000 books") Integer goal) {}

    // ---- admin ----

    public record UserCounts(long total, long admins, long librarians, long members, long suspended) {}

    public record BookCounts(long titles, long copies, long freeBooks, long textsStored) {}

    public record ReadingCounts(long readers, long booksStarted, long booksFinished) {}

    public record SignupDay(LocalDate date, long count) {}

    public record MostRead(Long bookId, String title, String authors, String coverUrl, long readers) {}

    public record AdminOverview(UserCounts users, BookCounts books, ReadingCounts reading, long reviews,
                                List<SignupDay> signupsByDay, List<MostRead> mostRead) {}

    public record AdminReviewDto(Long id, Long bookId, String bookTitle, Long memberId, String memberName, int rating,
                                 String comment, Instant createdAt) {}

    public record PasswordResetRequest(@NotBlank @Size(min = 8, max = 100, message = "Use at least 8 characters") String newPassword) {}

    public enum BulkAction { DELETE, SET_GENRE, ADD_COPY }

    public record BulkBooksRequest(@NotEmpty(message = "Pick at least one book") @Size(max = 500) List<@NotNull Long> ids,
                                   @NotNull(message = "Pick an action") BulkAction action,
                                   @Size(max = 60) String genre) {}

    public record TextStoreStatus(long freeBooks, long stored, boolean running, int queued, int done, int failed,
                                  String lastError) {}

    public record PrefetchRequest(@NotNull @Min(value = 1, message = "Pick at least 1 book") @Max(value = 2000, message = "Pick at most 2000 books") Integer limit) {}

    public record BulkResult(int done, int skipped, List<String> errors) {}

    public record GutenbergImportRequest(@NotNull(message = "Enter a Project Gutenberg book number") @Min(value = 1, message = "Enter a valid book number") @Max(value = 10_000_000, message = "Enter a valid book number") Integer gutenbergId,
                                         @Min(0) @Max(50) Integer copies) {}
}
