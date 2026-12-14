package com.shelfwise.repository;

import com.shelfwise.domain.LibrarySettings;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SettingsRepository extends JpaRepository<LibrarySettings, Long> {
}
