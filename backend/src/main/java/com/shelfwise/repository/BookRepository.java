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

    @Query("select b.genre, count(b) from Book b where b.genre is not null group by b.genre order by count(b) desc")
    List<Object[]> countByGenre();

    @Query("""
            select b from Book b where b.id <> :id and (b.genre = :genre or lower(b.authors) like lower(concat('%', :author, '%')))
            order by b.loanCount desc, b.ratingAvg desc""")
    List<Book> findSimilar(@Param("id") Long id, @Param("genre") String genre, @Param("author") String author, Pageable pageable);
}
