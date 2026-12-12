use super::*;

#[test]
fn stopping_never_moves_the_last_positive_cooldown_or_extends_the_deadline() {
    let mut window = Window::new(SECOND, 4 * SECOND);
    window.shorten(6 * SECOND);
    assert_eq!(window.end, 5 * SECOND);
    window.shorten(SECOND);
    window.shorten(3 * SECOND);
    assert_eq!(window.end, 2 * SECOND);
    assert_eq!(window.check_withdrawal(window.end), Ok(()));
    assert_eq!(
        window.check_withdrawal(window.end + GRACE),
        Err(MdnsError::DeadlineExceeded)
    );

    let mut after_reply = Window::new(SECOND, 30 * SECOND);
    after_reply.last_sent = 8 * SECOND;
    after_reply.shorten(10 * SECOND);
    assert_eq!(after_reply.end, 10 * SECOND);
}

#[test]
fn withdrawal_preserves_the_watermark_of_the_last_pre_send_check() {
    let mut previous = Sample {
        elapsed: SECOND,
        wall: 10 * SECOND,
        effective: 10 * SECOND,
    };
    previous = previous.next(2 * SECOND, 20 * SECOND).unwrap();
    assert!(matches!(
        previous.next(3 * SECOND, 19 * SECOND),
        Err(MdnsError::ClockInvalid)
    ));
    assert_eq!(
        previous.next(3 * SECOND, 20 * SECOND).unwrap().effective,
        21 * SECOND
    );
}

#[test]
fn delayed_queries_can_expire_without_displacing_withdrawal() {
    let window = Window::new(SECOND, 4 * SECOND);
    let request = Pending {
        query: vec![],
        due: 4 * SECOND - Duration::from_millis(10),
    };
    assert!(request.eligible(&window, request.due));
    assert!(!request.eligible(&window, 4 * SECOND));
    let stale = Pending {
        query: vec![],
        due: 3 * SECOND,
    };
    assert!(!stale.eligible(&window, 3 * SECOND + GRACE));
    assert_eq!(window.check_withdrawal(5 * SECOND), Ok(()));
}

#[test]
fn reply_delay_has_uniform_buckets_and_a_rejected_tail() {
    let mut counts = [0; 101];
    for raw in 0..=u16::MAX {
        if let Some(delay) = reply_delay(raw) {
            assert!((20..=120).contains(&delay));
            counts[usize::from(delay - 20)] += 1;
        }
    }
    assert_eq!(counts, [648; 101]);
}

#[test]
fn cooldown_is_measured_from_completion_and_the_last_second_is_reserved() {
    let window = Window::new(SECOND, 4 * SECOND);
    let tick = Duration::from_nanos(1);
    assert!(!window.may_send_positive(2 * SECOND - tick));
    assert!(window.may_send_positive(2 * SECOND));
    assert!(window.may_send_positive(4 * SECOND - tick));
    assert!(!window.may_send_positive(4 * SECOND));
    assert!(!window.may_send_positive(5 * SECOND));
}

#[test]
fn the_second_announcement_and_replies_never_extend_the_window() {
    let mut window = Window::new(SECOND, 4 * SECOND);
    window.last_sent = 2 * SECOND;
    assert!(!window.may_send_positive(2 * SECOND));
    assert!(window.may_send_positive(3 * SECOND));
    window.last_sent = 3 * SECOND;
    assert!(!window.may_send_positive(4 * SECOND));
    assert_eq!(window.end, 5 * SECOND);
    assert_eq!(
        window.check_active(window.end),
        Err(MdnsError::DeadlineExceeded)
    );
    assert_eq!(window.check_withdrawal(window.end), Ok(()));
}

#[test]
fn withdrawal_never_runs_early_late_or_too_close_to_a_positive_send() {
    let mut window = Window::new(SECOND, 4 * SECOND);
    for elapsed in [
        4 * SECOND,
        5 * SECOND + Duration::from_millis(250),
        6 * SECOND,
    ] {
        assert_eq!(
            window.check_withdrawal(elapsed),
            Err(MdnsError::DeadlineExceeded)
        );
    }
    window.last_sent = 4 * SECOND + Duration::from_nanos(1);
    assert_eq!(
        window.check_withdrawal(5 * SECOND),
        Err(MdnsError::DeadlineExceeded)
    );
}

#[test]
fn terminal_send_checks_both_clocks_after_the_plan_is_closed() {
    let sample = Sample {
        elapsed: SECOND,
        wall: 20 * SECOND,
        effective: 21 * SECOND,
    };
    assert_eq!(
        sample
            .next(SECOND, 19 * SECOND)
            .map(|point| point.effective),
        Err(MdnsError::ClockInvalid)
    );
    assert_eq!(
        sample
            .next(Duration::ZERO, 20 * SECOND)
            .map(|point| point.effective),
        Err(MdnsError::ClockInvalid)
    );
    assert_eq!(
        sample
            .next(2 * SECOND, 20 * SECOND)
            .map(|point| point.effective),
        Ok(22 * SECOND)
    );
    assert_eq!(
        sample
            .next(2 * SECOND, 23 * SECOND)
            .map(|point| point.effective),
        Ok(23 * SECOND)
    );
}
