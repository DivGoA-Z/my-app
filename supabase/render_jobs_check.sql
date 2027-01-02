-- supabase/render_jobs_check.sql
--
-- THE PICTURE-JOB LIMITS CHECK (§171; docs/SELF_CHECKING_PICTURES_SPEC.md,
-- Step 1). Paste the whole file into Supabase → SQL Editor and Run, after
-- re-running schema.sql. Like isolation_check.sql it works inside ONE
-- transaction and ROLLS BACK, so nothing it creates is kept.
--
-- What it proves, acting as a member of a test business through RLS:
--   1. with Self-checking pictures off (the default), no job starts;
--   2. a checked job makes at most 5 picture calls and 12 inspector calls:
--      the 6th picture call is refused;
--   3. a quick job makes 1 picture call and no inspector call;
--   4. a job that starts within the token limit finishes over it, and the
--      next press is refused; a quick picture needs less, so it still may;
--   5. a press costs one picture in the picture limit, whatever it takes;
--   6. the browser can't change a job's counters or status, or write a job
--      directly, and a job can't be claimed on after its 6 minutes;
--   (4 also checks that inspectors' answers are saved on the job, §175.)
--   7. a job that fails with no picture gives its picture back, but not
--      when a picture came back, and a late picture takes it again; the
--      chosen picture becomes the only final one (§177).
--
-- Success: one row, "ALL PICTURE-JOB CHECKS PASSED". Any failure stops with
-- a red error naming the check.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000e1', 'job-a@example.test', '{"full_name": "Job A", "business_name": "Job Kitchens"}');
-- Approving needs the master starter filled (as isolation_check.sql does).
do $$ begin perform public.refresh_starter_catalog('biz_default'); end $$;
create temp table jobcheck (business text) on commit drop;
insert into jobcheck values (public.approve_new_business('00000000-0000-4000-8000-0000000000e1'));
grant select on jobcheck to authenticated;

-- As the owner: own limits for the test business. 150,000 tokens a day:
-- room for one checked picture (typical 100,000), not two.
-- (Written directly: the admin_* functions ask is_super_admin(), which
-- the SQL editor isn't.)
insert into public.business_usage_limits (business_id, images_per_day, tokens_per_day)
  values ((select business from jobcheck), 10, 150000);

set local role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated"}', true); end $$;

do $$
declare r jsonb;
begin
  -- 1. Off by default (images off too: a new business starts all off).
  r := public.render_job_start('jc-off', 'checked', null, 'jc-layout');
  assert not (r->>'allowed')::boolean, '1: a job started with the switches off';
  assert not exists (select 1 from public.render_jobs), '1: a refused start left a job';
  raise notice '1. Switched off: no job starts. OK';
end $$;

-- The owner switches AI pictures and Self-checking pictures on (the
-- Clients page's switches), as the owner for a moment.
reset role;
update public.business_ai_services set images = true, self_check = true where business_id = (select business from jobcheck);
set local role authenticated;

do $$
declare r jsonb;
        i int;
begin
  -- 2. A checked job's caps.
  r := public.render_job_start('jc-checked', 'checked', null, 'jc-layout');
  assert (r->>'allowed')::boolean, '2: checked job refused: ' || coalesce(r->>'reason', '');
  assert (r->>'typicalTokens')::bigint = 100000, '2: typical tokens for a new business';
  for i in 1..5 loop
    assert (public.render_job_claim('jc-checked', 'picture')->>'allowed')::boolean, format('2: picture call %s refused', i);
  end loop;
  assert not (public.render_job_claim('jc-checked', 'picture')->>'allowed')::boolean, '2: a 6th picture call was allowed';
  for i in 1..12 loop
    assert (public.render_job_claim('jc-checked', 'inspector')->>'allowed')::boolean, format('2: inspector call %s refused', i);
  end loop;
  assert not (public.render_job_claim('jc-checked', 'inspector')->>'allowed')::boolean, '2: a 13th inspector call was allowed';
  raise notice '2. Checked job: 5 picture and 12 inspector calls, no more. OK';

  -- 4. It started within 150,000 and now uses 160,000: it still records
  -- every call (a started job always finishes)...
  perform public.render_job_record('jc-checked', 'picture', 40000, 20.5, 'gemini-nano-banana-3');
  perform public.render_job_record('jc-checked', 'picture', 40000, 18.0, 'gemini-nano-banana-3');
  perform public.render_job_record('jc-checked', 'inspector', 80000, 30.0, 'gemini-3.8-flash');
  assert (select tokens from public.render_jobs where id = 'jc-checked') = 160000, '4: job tokens';
  -- §175: an inspector's answer is saved on the job with its call.
  perform public.render_job_record('jc-checked', 'inspector', 0, 12.5, 'gemini-3.8-flash', '{"inspector": "blind", "answer": {"counts": []}}');
  perform public.render_job_record('jc-checked', 'inspector', 0, 14.0, 'gemini-3.8-flash', '{"inspector": "compare", "answer": {"layout_same": "yes"}}');
  assert (select jsonb_array_length(checks) from public.render_jobs where id = 'jc-checked') = 2, '4: both answers saved on the job';
  assert (public.my_usage_status()->'used'->>'tokens_day')::bigint = 160000, '4: tokens counted in the business limit';
  perform public.render_job_finish('jc-checked', 'done');
  -- ...and the next press is refused, checked or quick (over the limit).
  r := public.render_job_start('jc-next', 'checked', null, 'jc-layout');
  assert not (r->>'allowed')::boolean, '4: a checked job started over the limit';
  assert r->>'reason' like 'Not enough left for a checked picture today%', '4: wording: ' || coalesce(r->>'reason', '');
  assert not (public.render_job_start('jc-next-q', 'quick', null, 'jc-layout')->>'allowed')::boolean, '4: a quick job started over the limit';
  raise notice '4. Over the limit mid-job: the job finished, the next press is refused. OK';

  -- 5. One press = one picture, however many calls it made.
  assert (public.my_usage_status()->'used'->>'images_day')::int = 1, '5: one checked press = one picture';
  raise notice '5. One press counts one picture. OK';

  -- 6. The browser can't touch the counters, status or write jobs directly.
  begin
    perform public.render_job_update('jc-checked', '{"picture_calls": 0}');
    raise exception '6: the browser reset a job''s counter';
  exception when raise_exception then if sqlerrm not like 'Can''t change picture_calls%' then raise; end if; end;
  begin
    perform public.render_job_update('jc-checked', '{"status": "running"}');
    raise exception '6: the browser reopened a job';
  exception when raise_exception then if sqlerrm not like 'Can''t change status%' then raise; end if; end;
  update public.render_jobs set picture_calls = 0 where id = 'jc-checked';
  assert (select picture_calls from public.render_jobs where id = 'jc-checked') = 5, '6: a direct update changed a counter';
  begin
    insert into public.render_jobs (id, business_id, layout_id, mode) values ('jc-sneak', (select business from jobcheck), 'x', 'checked');
    raise exception '6: a job was written directly';
  exception when insufficient_privilege then null; end;
  perform public.render_job_update('jc-checked', '{"decisions": ["patch", "relight"]}');
  assert (select decisions from public.render_jobs where id = 'jc-checked') = '["patch", "relight"]', '6: the browser''s own record saved';
  assert not (public.render_job_claim('jc-checked', 'picture')->>'allowed')::boolean, '6: a call claimed on a finished job';
  raise notice '6. Counters and status are the database''s; the job record is the browser''s. OK';
end $$;

-- As the owner: clear the day's usage so a quick job fits again, and age
-- a job past its 6 minutes.
reset role;
delete from public.ai_usage_events where business_id = (select business from jobcheck);
set local role authenticated;

do $$
declare r jsonb;
begin
  -- 3. A quick job: one picture call, no inspector call.
  r := public.render_job_start('jc-quick', 'quick', null, 'jc-layout');
  assert (r->>'allowed')::boolean, '3: quick job refused: ' || coalesce(r->>'reason', '');
  assert (r->>'typicalTokens')::bigint = 20000, '3: typical tokens for a quick picture';
  assert not (public.render_job_claim('jc-quick', 'inspector')->>'allowed')::boolean, '3: a quick job made an inspector call';
  assert (public.render_job_claim('jc-quick', 'picture')->>'allowed')::boolean, '3: a quick job''s picture call refused';
  assert not (public.render_job_claim('jc-quick', 'picture')->>'allowed')::boolean, '3: a quick job made a 2nd picture call';
  raise notice '3. Quick job: one picture call, no inspector call. OK';

  -- 4 (cont.). With 130,000 of 150,000 used, a checked picture (typical
  -- 100,000) can't start but a quick one (20,000) can.
  perform public.render_job_record('jc-quick', 'picture', 130000, 20, 'gemini-nano-banana-3');
  assert not (public.render_job_start('jc-c2', 'checked', null, 'jc-layout')->>'allowed')::boolean, '4: checked started without room';
  assert (public.render_job_start('jc-q2', 'quick', null, 'jc-layout')->>'allowed')::boolean, '4: quick refused with room for it';
  raise notice '4. Room for a quick picture but not a checked one: only quick starts. OK';
end $$;

reset role;
update public.render_jobs set created_at = now() - interval '7 minutes' where id = 'jc-q2';
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.render_job_claim('jc-q2', 'picture');
  assert not (r->>'allowed')::boolean, '6: a call claimed after 6 minutes';
  assert (select status from public.render_jobs where id = 'jc-q2') = 'interrupted', '6: an out-of-time job is marked interrupted';
  -- What a call claimed in time used still counts if it comes back late.
  perform public.render_job_record('jc-q2', 'picture', 15000, 40, 'gemini-nano-banana-3');
  assert (select tokens from public.render_jobs where id = 'jc-q2') = 15000, '6: a late call''s tokens recorded';
  raise notice '6. After 6 minutes: no new calls, the job is interrupted, late usage still counts. OK';
end $$;

-- As the owner: clear the usage again for 7.
reset role;
delete from public.ai_usage_events where business_id = (select business from jobcheck);
set local role authenticated;
do $$
declare
  b text := (select business from jobcheck);
  pics int;
begin
  -- 7. No picture came back: the picture is given back, tokens still count.
  assert (public.render_job_start('jc-none', 'quick', null, 'jc-layout')->>'allowed')::boolean, '7: start refused';
  perform public.render_job_claim('jc-none', 'picture');
  perform public.render_job_record('jc-none', 'picture', 9000, 30, 'gemini-nano-banana-3', '{"image": false}');
  perform public.render_job_finish('jc-none', 'failed');
  assert (public.my_usage_status()->'used'->>'images_day')::int = 0, '7: a job with no picture still counted one';
  assert (public.my_usage_status()->'used'->>'tokens_day')::bigint = 9000, '7: the failed call''s tokens weren''t counted';
  -- ...and a picture that comes back after that takes it again.
  perform public.render_job_record('jc-none', 'picture', 1000, 130, 'gemini-nano-banana-3', '{"image": true}');
  assert (public.my_usage_status()->'used'->>'images_day')::int = 1, '7: a late picture wasn''t counted';
  -- A picture came back: failing doesn't give it back.
  assert (public.render_job_start('jc-made', 'checked', null, 'jc-layout')->>'allowed')::boolean, '7: start refused (2)';
  perform public.render_job_claim('jc-made', 'picture');
  perform public.render_job_record('jc-made', 'picture', 20000, 30, 'gemini-nano-banana-3', '{"image": true}');
  perform public.render_job_finish('jc-made', 'failed');
  pics := (public.my_usage_status()->'used'->>'images_day')::int;
  assert pics = 2, format('7: a job with a picture was given back (%s pictures)', pics);
  assert (select jsonb_array_length(checks) from public.render_jobs where id = 'jc-made') = 0, '7: a picture call''s result went into checks';
  -- The chosen picture is the only final one.
  insert into public.design_renders (id, business_id, layout_id, image_path, image_url, job_id, attempt, is_final, check_status)
    values ('jc-r1', b, 'jc-layout', 'p1', 'u1', 'jc-made', 'start-a', true, 'not_checked'),
           ('jc-r2', b, 'jc-layout', 'p2', 'u2', 'jc-made', 'start-b', false, null);
  perform public.render_job_choose('jc-made', 'jc-r2', 'has_faults');
  assert (select array_agg(id order by id) from public.design_renders where job_id = 'jc-made' and is_final) = array['jc-r2'], '7: not the chosen picture final';
  assert (select check_status from public.design_renders where id = 'jc-r2') = 'has_faults', '7: check status not saved';
  begin
    perform public.render_job_choose('jc-made', 'jc-r-other', 'matches');
    raise exception '7: chose a picture from outside the job';
  exception when raise_exception then if sqlerrm not like 'No such picture in this job%' then raise; end if; end;
  assert (public.my_usage_status()->'typicalTokens'->>'checked')::bigint = 100000, '7: typical tokens in Your usage';
  raise notice '7. No picture: given back; a picture: kept; the chosen picture is final. OK';
  raise notice 'ALL PICTURE-JOB CHECKS PASSED';
end $$;

rollback;

-- Only reached if every check above passed (an error stops the run).
select 'ALL PICTURE-JOB CHECKS PASSED' as result;
