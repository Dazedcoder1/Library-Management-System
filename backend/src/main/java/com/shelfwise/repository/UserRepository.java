package com.shelfwise.repository;

import com.shelfwise.domain.Role;
import com.shelfwise.domain.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long>, JpaSpecificationExecutor<User> {
    Optional<User> findByEmailIgnoreCase(String email);
    Optional<User> findByCardNumberIgnoreCase(String cardNumber);
    boolean existsByEmailIgnoreCase(String email);
    boolean existsByCardNumber(String cardNumber);
    long countByRole(Role role);
}
