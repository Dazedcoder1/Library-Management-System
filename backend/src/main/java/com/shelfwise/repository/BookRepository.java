package com.shelfwise.repository;

import com.shelfwise.domain.Book;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface BookRepository extends JpaRepository<Book, Long>, JpaSpecificationExecutor<Book> {
    boolean existsByIsbn(String isbn);
    boolean existsByReadUrl(String readUrl);

    @Query("select b.id from Book b where b.readUrl like 'https://www.gutenberg.org/ebooks/%' "
            + "and not exists (select t.bookId from BookText t where t.bookId = b.id) "
            + "order by b.loanCount desc, b.ratingCount desc, b.id")
    List<Long> freeBooksWithoutText(Pageable pageable);
    long countByReadUrlStartingWith(String prefix);

    @Query("select b.genre, count(b) from Book b where b.genre is not null group by b.genre order by count(b) desc")
    List<Object[]> countByGenre();

    @Query("""
            select b from Book b where b.id <> :id and (b.genre = :genre or lower(b.authors) like lower(concat('%', :author, '%')))
            order by b.loanCount desc, b.ratingAvg desc""")
    List<Book> findSimilar(@Param("id") Long id, @Param("genre") String genre, @Param("author") String author, Pageable pageable);

    long countByFileKeyIsNotNull();

    long countByCoverKeyIsNotNull();
}
