Library Management System – Java (File-Based)

A simple and efficient Library Management System built using Core Java, OOP principles, and file handling (TXT storage) — with features like adding books, issuing books, returning books, adding/removing members, and persistent data storage without any database.

This project is ideal for beginners, students, and academic mini-projects.

    Features
    * Book Management

Add new books with ID, Title, Author

View all books

Search books by ID

Issue books to members

Return books

Automatically updates book status in books.txt

     Member Management

Add new library members

Remove members (only if they have no issued books)

Member details stored in members.txt

     Issuing System

Issue a book only if:

Book exists

Book is not already issued

Member exists

Return a book and update:

books.txt

issued.txt

     Persistent File Storage

The system uses three text files:

File	Purpose
books.txt	Stores all book records
members.txt	Stores library members
issued.txt	Tracks issued books

All operations automatically update these files to maintain consistency.

     Project Structure (Packages & Classes)
Library/
│
├── Main.java             → Runs menu-driven console app
├── LibrarySys.java       → Core system logic (Books, Members, Issue handling)
├── Book.java             → Book model class
├── Member.java           → Member model class
├── IssueRecord.java      → Stores issued book data
└── Storage.java          → Handles file read/write operations

     How It Works

The system loads data from text files at startup.

User interacts through a console menu.

Every action updates the appropriate list + writes back to file.

Issued books are tracked separately in issued.txt.

Members cannot be deleted if they have issued books.

     Technologies Used

Java 17+ (Core Java)

OOP (Encapsulation, Abstraction, Modular Design)

File Handling (BufferedReader, BufferedWriter, FileReader, FileWriter)

Collections Framework (ArrayList, List)

     Sample Output (Console)
===== LIBRARY MENU =====
1. Add Book
2. Add Member
3. View Books
4. Search Book
5. Issue Book
6. Return Book
7. Remove Member
8. Exit
Enter choice:

       How to Run
Using Terminal
cd Library
javac *.java
java Main

Using IDE (Eclipse)

Import project as Java Project

Set package name to Library

Run Main.java

      Future Improvements

GUI version using Swing / JavaFX

Replace text files with MySQL/SQLite database

Add admin login system

Book categories, due dates, fine calculation




    Author

Shams Tahzib
(MTech CSE – JIIT)
Passionate about Java, UI/UX, and system design.
