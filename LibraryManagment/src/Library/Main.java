package Library;
import java.util.*;

public class Main {
    public static void main(String[] args) {

        LibrarySys lib = new LibrarySys();
        try (Scanner sc = new Scanner(System.in)) {
			while (true) {
			    System.out.println("\n===== LIBRARY MENU =====");
			    System.out.println("1. Add Book");
			    System.out.println("2. Add Member");
			    System.out.println("3. View Books");
			    System.out.println("4. Search Book");
			    System.out.println("5. Issue Book");
			    System.out.println("6. Return Book");
			    System.out.println("7. Exit");

			    System.out.print("Enter choice: ");
			    int ch = sc.nextInt();
			    sc.nextLine();

			    switch (ch) {
			        case 1:
			            System.out.print("Book ID: ");
			            int id = sc.nextInt(); sc.nextLine();
			            System.out.print("Title: ");
			            String title = sc.nextLine();
			            System.out.print("Author: ");
			            String author = sc.nextLine();
			            lib.addBook(id, title, author);
			            break;

			        case 2:
			            System.out.print("Member ID: ");
			            int mid = sc.nextInt(); sc.nextLine();
			            System.out.print("Name: ");
			            String name = sc.nextLine();
			            lib.addMember(mid, name);
			            break;

			        case 3:
			            lib.viewBooks();
			            break;

			        case 4:
			            System.out.print("Enter Book ID: ");
			            lib.searchBook(sc.nextInt());
			            break;

			        case 5:
			            System.out.print("Enter Book ID: ");
			            int bid = sc.nextInt();
			            System.out.print("Enter Member ID: ");
			            int memid = sc.nextInt();
			            lib.issueBook(bid, memid);
			            break;

			        case 6:
			            System.out.print("Enter Book ID to return: ");
			            lib.returnBook(sc.nextInt());
			            break;

			        case 7:
			            System.out.println("Exiting...");
			            System.exit(0);

			        default:
			            System.out.println("Invalid choice!");
			    }
			}
		}
    }
}
