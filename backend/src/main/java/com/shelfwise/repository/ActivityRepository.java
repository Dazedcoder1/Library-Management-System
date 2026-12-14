package com.shelfwise.repository;

import com.shelfwise.domain.Activity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface ActivityRepository extends JpaRepository<Activity, Long>, JpaSpecificationExecutor<Activity> {
    @Query("select distinct a.action from Activity a order by a.action")
    List<String> actions();

    List<Activity> findTop15ByOrderByCreatedAtDescIdDesc();
}
