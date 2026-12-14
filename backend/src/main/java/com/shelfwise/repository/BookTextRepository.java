package com.shelfwise.repository;

import com.shelfwise.domain.BookText;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BookTextRepository extends JpaRepository<BookText, Long> {
}
