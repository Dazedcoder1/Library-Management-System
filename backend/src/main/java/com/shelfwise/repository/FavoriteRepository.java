package com.shelfwise.repository;

import com.shelfwise.domain.Favorite;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FavoriteRepository extends JpaRepository<Favorite, Favorite.Key> {
    List<Favorite> findByUserIdOrderByCreatedAtDesc(Long userId);

    boolean existsByUserIdAndBookId(Long userId, Long bookId);

    long countByUserId(Long userId);
}
