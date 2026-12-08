-- Banting Scrabble Academy V14: QR class-package receipt verification.
-- Apply ONCE after existing students/payments/parent_* and payment_requests migrations.
-- Receipt content is never stored in this table or Supabase Storage.

create extension if not exists pgcrypto;

create table if not exists public.qr_class_payment_submissions (
  id uuid primary key default gen_random_uuid(),
  parent_user_id uuid not null references auth.users(id),
  student_id text not null references public.students(student_id),
  student_name text not null,
  parent_name text not null,
  cycle_number integer not null check (cycle_number > 0),
  amount numeric(10,2) not null default 50 check (amount = 50),
  bank_reference text,
  receipt_name text not null,
  receipt_mime text not null check (receipt_mime in ('image/jpeg','image/png','application/pdf')),
  receipt_bytes integer not null check (receipt_bytes > 0 and receipt_bytes <= 5242880),
  status text not null default 'Sending'
    check (status in ('Sending','Pending Verification','Approved','Rejected','Delivery Failed')),
  whatsapp_media_id text,
  whatsapp_message_id text,
  delivery_error text,
  review_reason text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  payment_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing pre-email submissions used the former messaging channel.
alter table public.qr_class_payment_submissions
  add column if not exists notification_channel text not null default 'whatsapp'
    check (notification_channel in ('email','whatsapp')),
  add column if not exists email_message_id text,
  add column if not exists email_accepted_count smallint;
alter table public.qr_class_payment_submissions alter column notification_channel set default 'email';

-- A new attempt is allowed only after a rejection/delivery failure.
create unique index if not exists qr_class_one_open_request_per_cycle
  on public.qr_class_payment_submissions(student_id,cycle_number)
  where status in ('Sending','Pending Verification','Approved');
create index if not exists qr_class_status_created
  on public.qr_class_payment_submissions(status,created_at desc);
create index if not exists qr_class_parent_idx
  on public.qr_class_payment_submissions(parent_user_id,created_at desc);

create or replace function public.qr_class_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
drop trigger if exists qr_class_updated_at on public.qr_class_payment_submissions;
create trigger qr_class_updated_at before update on public.qr_class_payment_submissions
for each row execute function public.qr_class_touch_updated_at();

alter table public.qr_class_payment_submissions enable row level security;
revoke all on table public.qr_class_payment_submissions from anon;
revoke insert,update,delete on table public.qr_class_payment_submissions from authenticated;
grant select on table public.qr_class_payment_submissions to authenticated;
grant select,insert,update on table public.qr_class_payment_submissions to service_role;

-- Only allow read access; authenticated users cannot forge approvals or media delivery.
drop policy if exists qr_class_parent_read on public.qr_class_payment_submissions;
create policy qr_class_parent_read on public.qr_class_payment_submissions
for select to authenticated using (parent_user_id = (select auth.uid()));
drop policy if exists qr_class_teacher_read on public.qr_class_payment_submissions;
create policy qr_class_teacher_read on public.qr_class_payment_submissions
for select to authenticated using (public.is_teacher());

-- Atomic, server-only transition: prevents the same QR submission being paid twice.
-- Teacher authentication/role is checked by the Edge Function before calling.
create or replace function public.review_qr_class_payment(
  p_request_id uuid,
  p_action text,
  p_reason text,
  p_reviewer uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.qr_class_payment_submissions%rowtype;
  v_payment_id text;
begin
  if p_action not in ('approve','reject') then raise exception 'Invalid review action.'; end if;
  select * into r from public.qr_class_payment_submissions where id=p_request_id for update;
  if not found then raise exception 'QR payment request not found.'; end if;
  if r.status <> 'Pending Verification' then raise exception 'This QR payment was already reviewed or is not ready.'; end if;
  if p_action='reject' then
    if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'A rejection reason is required.'; end if;
    update public.qr_class_payment_submissions set status='Rejected',review_reason=left(trim(p_reason),500),reviewed_by=p_reviewer,reviewed_at=now()
      where id=p_request_id;
    return jsonb_build_object('status','Rejected','request_id',p_request_id);
  end if;
  -- Lock the student to serialize competing QR approvals for the same student.
  perform 1 from public.students where student_id=r.student_id and active is distinct from false for update;
  if not found then raise exception 'Student is not active.'; end if;
  if exists (
    select 1 from public.payments p
    where p.student_id=r.student_id and p.cycle_number=r.cycle_number and lower(p.status)='paid'
  ) then raise exception 'This class package already has a paid payment. Refresh before reviewing.'; end if;
  if exists (
    select 1 from public.payment_requests p
    where p.student_id=r.student_id and p.cycle_number=r.cycle_number and p.status='Paid'
  ) then raise exception 'Billplz has already received payment for this package.'; end if;

  v_payment_id := 'QR-' || replace(r.id::text,'-','');
  insert into public.payments(
    payment_id,student_id,cycle_number,amount,payment_date,classes_covered,status,
    notes,attendance_ids_covered,payment_type,prepaid
  ) values (
    v_payment_id,r.student_id,r.cycle_number,50,current_date,'Next 4 classes','Paid',
    'Verified DuitNow QR. Request: '||r.id::text||
      case when nullif(r.bank_reference,'') is null then '' else ' · Bank ref: '||r.bank_reference end,
    '','4-Class Package','Yes'
  );
  update public.qr_class_payment_submissions set status='Approved',payment_id=v_payment_id,
    reviewed_by=p_reviewer,review_reason=null,reviewed_at=now() where id=p_request_id;
  return jsonb_build_object('status','Approved','request_id',p_request_id,'payment_id',v_payment_id);
end;
$$;
revoke all on function public.review_qr_class_payment(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.review_qr_class_payment(uuid,text,text,uuid) to service_role;
