-- Number Health (28 Dec 2026): results come from CallVerifier only; nobody sets one from the page.
revoke execute on function public.number_health_mark(date, text, text) from authenticated;
