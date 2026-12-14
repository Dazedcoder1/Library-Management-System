package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.CirculationService;
import com.shelfwise.service.FineService;
import com.shelfwise.service.HoldService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
public class CirculationController {

    private final CirculationService circulation;
    private final HoldService holds;
    private final FineService fines;
    private final CurrentUser current;

    public CirculationController(CirculationService circulation, HoldService holds, FineService fines, CurrentUser current) {
        this.circulation = circulation;
        this.holds = holds;
        this.fines = fines;
        this.current = current;
    }

    // ---- loans ----

    @GetMapping("/loans")
    @PreAuthorize(BookController.STAFF)
    public PageDto<LoanDto> loans(@RequestParam(required = false) String status,
                                  @RequestParam(required = false) Long memberId,
                                  @RequestParam(required = false) String q,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size) {
        return circulation.list(status, memberId, q, page, size);
    }

    @PostMapping("/loans/checkout")
    @PreAuthorize(BookController.STAFF)
    @ResponseStatus(HttpStatus.CREATED)
    public LoanDto checkout(@Valid @RequestBody CheckoutRequest req) {
        return circulation.checkout(req, current.get());
    }

    @PostMapping("/loans/{id}/renew")
    public LoanDto renew(@PathVariable Long id) {
        return circulation.renew(id, current.get());
    }

    @PostMapping("/loans/{id}/return")
    @PreAuthorize(BookController.STAFF)
    public ReturnResult returnLoan(@PathVariable Long id) {
        return circulation.returnLoan(id, current.get());
    }

    @PostMapping("/loans/return")
    @PreAuthorize(BookController.STAFF)
    public ReturnResult returnByBarcode(@Valid @RequestBody BarcodeRequest req) {
        return circulation.returnByBarcode(req.barcode(), current.get());
    }

    @PostMapping("/loans/{id}/lost")
    @PreAuthorize(BookController.STAFF)
    public LoanDto lost(@PathVariable Long id) {
        return circulation.markLost(id, current.get());
    }

    // ---- holds ----

    @GetMapping("/holds")
    @PreAuthorize(BookController.STAFF)
    public PageDto<HoldDto> holds(@RequestParam(required = false) String status,
                                  @RequestParam(required = false) Long memberId,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size) {
        return holds.list(status, memberId, page, size);
    }

    @PostMapping("/holds")
    @ResponseStatus(HttpStatus.CREATED)
    public HoldDto placeHold(@Valid @RequestBody HoldRequest req) {
        return holds.place(req, current.get());
    }

    @DeleteMapping("/holds/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancelHold(@PathVariable Long id) {
        holds.cancel(id, current.get());
    }

    @PostMapping("/holds/{id}/checkout")
    @PreAuthorize(BookController.STAFF)
    @ResponseStatus(HttpStatus.CREATED)
    public LoanDto checkoutHold(@PathVariable Long id) {
        return circulation.checkoutHold(id, current.get());
    }

    // ---- fines ----

    @GetMapping("/fines")
    @PreAuthorize(BookController.STAFF)
    public PageDto<FineDto> fines(@RequestParam(required = false) String status,
                                  @RequestParam(required = false) Long memberId,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size) {
        return fines.list(status, memberId, page, size);
    }

    @PostMapping("/fines")
    @PreAuthorize(BookController.STAFF)
    @ResponseStatus(HttpStatus.CREATED)
    public FineDto addFine(@Valid @RequestBody FineRequest req) {
        return fines.create(req, current.get());
    }

    @PostMapping("/fines/{id}/pay")
    @PreAuthorize(BookController.STAFF)
    public FineDto pay(@PathVariable Long id) {
        return fines.pay(id, current.get());
    }

    @PostMapping("/fines/{id}/waive")
    @PreAuthorize(BookController.STAFF)
    public FineDto waive(@PathVariable Long id, @Valid @RequestBody(required = false) NoteRequest req) {
        return fines.waive(id, req == null ? null : req.note(), current.get());
    }

    // ---- my account ----

    @GetMapping("/me/summary")
    public MeSummary summary() {
        return circulation.summary(current.get());
    }

    @GetMapping("/me/loans")
    public List<LoanDto> myLoans(@RequestParam(required = false) String status) {
        return circulation.mine(current.get(), status);
    }

    @GetMapping("/me/holds")
    public List<HoldDto> myHolds() {
        return holds.mine(current.get());
    }

    @GetMapping("/me/fines")
    public List<FineDto> myFines() {
        return fines.mine(current.get());
    }
}
