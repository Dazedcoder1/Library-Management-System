package com.shelfwise.service;

import com.shelfwise.domain.LibrarySettings;
import com.shelfwise.domain.User;
import com.shelfwise.repository.SettingsRepository;
import com.shelfwise.web.dto.Dtos.SettingsDto;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SettingsService {

    private final SettingsRepository repo;
    private final ActivityService activity;

    public SettingsService(SettingsRepository repo, ActivityService activity) {
        this.repo = repo;
        this.activity = activity;
    }

    @Transactional(readOnly = true)
    public LibrarySettings current() {
        return repo.findById(LibrarySettings.SINGLETON_ID)
                .orElseThrow(() -> new IllegalStateException("library_settings row is missing"));
    }

    @Transactional
    public void rename(String libraryName) {
        LibrarySettings s = current();
        s.setLibraryName(libraryName);
        repo.save(s);
    }

    @Transactional(readOnly = true)
    public SettingsDto get() {
        return toDto(current());
    }

    @Transactional
    public SettingsDto update(SettingsDto dto, User actor) {
        LibrarySettings s = current();
        s.setLibraryName(dto.libraryName().trim());
        s.setCurrency(dto.currency());
        s.setLoanDays(dto.loanDays());
        s.setRenewalDays(dto.renewalDays());
        s.setMaxRenewals(dto.maxRenewals());
        s.setMaxActiveLoans(dto.maxActiveLoans());
        s.setFinePerDay(dto.finePerDay());
        s.setMaxFinePerLoan(dto.maxFinePerLoan());
        s.setLostItemFee(dto.lostItemFee());
        s.setHoldPickupDays(dto.holdPickupDays());
        s.setFineBlockThreshold(dto.fineBlockThreshold());
        String note = dto.announcement() == null ? "" : dto.announcement().strip();
        s.setAnnouncement(note.isEmpty() ? null : note);
        if (dto.allowRegistration() != null) s.setAllowRegistration(dto.allowRegistration());
        if (dto.readerEnabled() != null) s.setReaderEnabled(dto.readerEnabled());
        activity.record(actor, "SETTINGS", "updated the library settings");
        return toDto(repo.save(s));
    }

    private static SettingsDto toDto(LibrarySettings s) {
        return new SettingsDto(s.getLibraryName(), s.getCurrency(), s.getLoanDays(), s.getRenewalDays(),
                s.getMaxRenewals(), s.getMaxActiveLoans(), s.getFinePerDay(), s.getMaxFinePerLoan(),
                s.getLostItemFee(), s.getHoldPickupDays(), s.getFineBlockThreshold(), s.getAnnouncement(),
                s.isAllowRegistration(), s.isReaderEnabled());
    }
}
