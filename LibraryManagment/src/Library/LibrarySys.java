package Library;
import java.util.*;


public class LibrarySys {

    private List<Book> books = new ArrayList<>();
    private List<Member> members = new ArrayList<>();
    private List<IssueRecord> issuedBooks = new ArrayList<>();

    public LibrarySys() {
        loadData();
    }

    private void loadData() {
        // Load Books
        for (String line : Storage.readFile("books.txt")) {
            String[] parts = line.split("\\|");
            books.add(new Book(Integer.parseInt(parts[0].trim()),
                               parts[1].trim(),
                               parts[2].trim(),
                               Boolean.parseBoolean(parts[3].trim())));
        }

        // Load Members
        for (String line : Storage.readFile("members.txt")) {
            String[] parts = line.split("\\|");
            members.add(new Member(Integer.parseInt(parts[0].trim()), parts[1].trim()));
        }

        // Load Issued Records
        for (String line : Storage.readFile("issued.txt")) {
            String[] parts = line.split("\\|");
            issuedBooks.add(new IssueRecord(Integer.parseInt(parts[0].trim()),
                                            Integer.parseInt(parts[1].trim())));
        }
    }

    // ---- CRUD OPERATIONS ----

    public void addBook(int id, String title, String author) {
        books.add(new Book(id, title, author, false));
        Storage.appendToFile("books.txt", id + " | " + title + " | " + author + " | false");
        System.out.println("Book added!");
    }

    public void addMember(int id, String name) {
        members.add(new Member(id, name));
        Storage.appendToFile("members.txt", id + " | " + name);
        System.out.println("Member added!");
    }

    public void viewBooks() {
        System.out.println("\n--- BOOK LIST ---");
        books.forEach(System.out::println);
    }

    public void searchBook(int id) {
        for (Book b : books) {
            if (b.getId() == id) {
                System.out.println("FOUND: " + b);
                return;
            }
        }
        System.out.println("Book not found!");
    }

    public void issueBook(int bookId, int memberId) {
        for (Book book : books) {
            if (book.getId() == bookId && !book.isIssued()) {

                book.setIssued(true);
                issuedBooks.add(new IssueRecord(bookId, memberId));

                // update file
                saveBooks();
                Storage.appendToFile("issued.txt", bookId + " | " + memberId);

                System.out.println("Book issued successfully!");
                return;
            }
        }
        System.out.println("Book is not available!");
    }

    public void returnBook(int bookId) {
        for (Book book : books) {
            if (book.getId() == bookId && book.isIssued()) {

                book.setIssued(false);
                saveBooks();
                removeIssueRecord(bookId);

                System.out.println("Book returned successfully!");
                return;
            }
        }
        System.out.println("Book not found or not issued!");
    }

    private void removeIssueRecord(int bookId) {
        issuedBooks.removeIf(ir -> ir.getBookId() == bookId);
        List<String> updated = new ArrayList<>();
        for (IssueRecord ir : issuedBooks)
            updated.add(ir.getBookId() + " | " + ir.getMemberId());
        Storage.overwriteFile("issued.txt", updated);
    }

    private void saveBooks() {
        List<String> list = new ArrayList<>();
        for (Book b : books) {
            list.add(b.getId() + " | " + b.getTitle() + " | " + b.getAuthor() + " | " + b.isIssued());
        }
        Storage.overwriteFile("books.txt", list);
    }
    
    
    public List<Book> getBooks() {
        return books;
    }

    public Book findBook(int id) {
        for (Book b : books) {
            if (b.getId() == id) return b;
        }
        return null;
    }

}




