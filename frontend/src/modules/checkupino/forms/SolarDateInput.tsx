import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from "react";
import { Popover } from "reactstrap";
import { normalizeNumericInput, type ProductLocale } from "../preferences/localization";
import {
  addIsoDays,
  formatSolarDateInput,
  iranWeekday,
  iranWeekdays,
  isoFromSolarDate,
  parseSolarDateInput,
  shiftSolarMonth,
  solarDateFromIso,
  solarDateLabel,
  solarDigits,
  solarMonthDays,
  solarMonthNames,
  tehranToday,
  type SolarMonth,
} from "../preferences/solarCalendar";
import "./solar-date-input.css";

const copy = {
  ar: {
    open: "فتح التقويم الهجري الشمسي",
    calendar: "التقويم الهجري الشمسي",
    previous: "الشهر السابق",
    next: "الشهر التالي",
    month: "الشهر الهجري الشمسي",
    year: "السنة الهجرية الشمسية",
    today: "اليوم",
    time: "الوقت",
    placeholder: "YYYY/MM/DD",
    invalid: "أدخل تاريخًا هجريًا شمسيًا صحيحًا بالصيغة YYYY/MM/DD.",
    range: "اختر تاريخًا ضمن النطاق المسموح به.",
  },
  en: {
    open: "Open Solar Hijri calendar",
    calendar: "Solar Hijri calendar",
    previous: "Previous month",
    next: "Next month",
    month: "Solar Hijri month",
    year: "Solar Hijri year",
    today: "Today",
    time: "Time",
    placeholder: "YYYY/MM/DD",
    invalid: "Enter a valid Solar Hijri date in YYYY/MM/DD format.",
    range: "Choose a date within the allowed range.",
  },
  fa: {
    open: "باز کردن تقویم شمسی",
    calendar: "تقویم شمسی",
    previous: "ماه قبل",
    next: "ماه بعد",
    month: "ماه شمسی",
    year: "سال شمسی",
    today: "امروز",
    time: "ساعت",
    placeholder: "سال/ماه/روز",
    invalid: "تاریخ شمسی معتبر را با قالب سال/ماه/روز وارد کنید.",
    range: "تاریخی در بازه مجاز انتخاب کنید.",
  },
};

interface DateBounds {
  readonly min?: string;
  readonly max?: string;
}

function allowed(date: string, { min, max }: DateBounds) {
  return !!date && (!min || date >= min) && (!max || date <= max);
}

function clamp(date: string, { min, max }: DateBounds) {
  if (min && date < min) return min;
  if (max && date > max) return max;
  return date;
}

function SolarCalendar({
  id,
  selected,
  locale,
  bounds,
  onSelect,
  onClose,
}: {
  readonly id: string;
  readonly selected: string;
  readonly locale: ProductLocale;
  readonly bounds: DateBounds;
  readonly onSelect: (date: string) => void;
  readonly onClose: () => void;
}) {
  const labels = copy[locale];
  const today = tehranToday();
  const [active, setActive] = useState(() => clamp(selected || today, bounds));
  const focusOnRender = useRef(true);
  const activeButton = useRef<HTMLButtonElement>(null);
  const shown = solarDateFromIso(active) ?? solarDateFromIso(today)!;
  const days = solarMonthDays(shown);
  const offset = iranWeekday(days[0] ?? "");
  const months = solarMonthNames(locale);
  const weekdays = iranWeekdays(locale);
  const rtl = locale !== "en";

  useEffect(() => {
    if (focusOnRender.current) activeButton.current?.focus();
    focusOnRender.current = false;
  }, [active]);

  const adjacentDay = (month: SolarMonth) =>
    solarMonthDays(month).find((day) => allowed(day, bounds));
  const previous = adjacentDay(shiftSolarMonth(shown, -1));
  const next = adjacentDay(shiftSolarMonth(shown, 1));
  const changeMonth = (month: SolarMonth) => {
    const first = isoFromSolarDate({ ...month, day: 1 });
    if (first) setActive(clamp(first, bounds));
  };
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const steps: Record<string, number> = {
      ArrowLeft: rtl ? 1 : -1,
      ArrowRight: rtl ? -1 : 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -iranWeekday(date),
      End: 6 - iranWeekday(date),
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const target = addIsoDays(date, step);
    if (allowed(target, bounds) && solarDateFromIso(target) && target !== active) {
      focusOnRender.current = true;
      setActive(target);
    }
  };

  return (
    <dialog
      id={id}
      open
      aria-label={labels.calendar}
      className="position-static w-100 m-0 p-2 border-0 bg-transparent text-body"
      dir={rtl ? "rtl" : "ltr"}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="d-flex align-items-center gap-1 mb-2">
        <button
          type="button"
          className="btn btn-sm btn-soft-primary"
          aria-label={labels.previous}
          disabled={!previous}
          onClick={() => previous && setActive(previous)}
        >
          <i
            className={rtl ? "ri-arrow-right-s-line" : "ri-arrow-left-s-line"}
            aria-hidden="true"
          />
        </button>
        <select
          className="form-select form-select-sm"
          aria-label={labels.month}
          value={shown.month}
          onChange={(event) => changeMonth({ year: shown.year, month: Number(event.target.value) })}
        >
          {months.map((label, index) => (
            <option key={label} value={index + 1}>
              {label}
            </option>
          ))}
        </select>
        <input
          key={shown.year}
          className="form-control form-control-sm solar-calendar-year"
          aria-label={labels.year}
          inputMode="numeric"
          dir="ltr"
          maxLength={4}
          defaultValue={solarDigits(shown.year, locale)}
          onBlur={(event) => {
            const year = Number(normalizeNumericInput(event.currentTarget.value));
            if (Number.isInteger(year) && year >= 1 && year <= 9378) {
              changeMonth({ year, month: shown.month });
            }
            event.currentTarget.value = solarDigits(shown.year, locale);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-sm btn-soft-primary"
          aria-label={labels.next}
          disabled={!next}
          onClick={() => next && setActive(next)}
        >
          <i
            className={rtl ? "ri-arrow-left-s-line" : "ri-arrow-right-s-line"}
            aria-hidden="true"
          />
        </button>
      </div>
      <table
        className="table table-borderless table-sm text-center mb-1 solar-calendar-days"
        aria-label={`${months[shown.month - 1]} ${solarDigits(shown.year, locale)}`}
      >
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th className="small fw-normal text-muted" scope="col" key={day}>
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.ceil((offset + days.length) / 7) }, (_, row) => (
            <tr key={`${days[0]}-${row}`}>
              {weekdays.map((weekday, column) => {
                const index = row * 7 + column - offset;
                const date = days[index];
                return (
                  <td className="p-0" key={weekday}>
                    {date && (
                      <button
                        type="button"
                        className={`btn btn-sm w-100 ${date === selected ? "btn-primary" : "btn-ghost-secondary text-body"}`}
                        aria-label={solarDateLabel(date, locale)}
                        aria-pressed={date === selected}
                        aria-current={date === today ? "date" : undefined}
                        disabled={!allowed(date, bounds)}
                        tabIndex={date === active ? 0 : -1}
                        ref={date === active ? activeButton : undefined}
                        onKeyDown={(event) => moveFocus(event, date)}
                        onClick={() => onSelect(date)}
                      >
                        {solarDigits(index + 1, locale)}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        className="btn btn-sm btn-soft-primary"
        disabled={!allowed(today, bounds)}
        onClick={() => onSelect(today)}
      >
        {labels.today}
      </button>
    </dialog>
  );
}

export interface SolarDateInputProps
  extends
    DateBounds,
    Omit<
      InputHTMLAttributes<HTMLInputElement>,
      "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
    > {
  readonly locale?: ProductLocale;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (date: string) => void;
}

export const SolarDateInput = forwardRef<HTMLInputElement, SolarDateInputProps>(
  function SolarDateInput(
    {
      locale = "fa",
      value,
      defaultValue = "",
      onValueChange,
      min,
      max,
      name,
      className = "form-control",
      disabled,
      readOnly,
      onBlur,
      onKeyDown,
      ...inputProps
    },
    ref,
  ) {
    const calendarId = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const container = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement | null>(null);
    const labels = copy[locale];
    const [internalValue, setInternalValue] = useState(defaultValue);
    const [draft, setDraft] = useState<{
      wire: string;
      text: string;
      error: "invalid" | "range" | null;
    } | null>(null);
    const [open, setOpen] = useState(false);
    const date = value ?? internalValue;
    const entered = draft?.wire === date ? draft : null;
    const error = entered?.error;

    useEffect(() => {
      input.current?.setCustomValidity(error ? labels[error] : "");
    }, [error, labels]);

    useEffect(() => {
      if (!open) return;
      const closeOutside = (event: PointerEvent) => {
        if (event.target instanceof Node && !container.current?.contains(event.target))
          setOpen(false);
      };
      document.addEventListener("pointerdown", closeOutside);
      return () => document.removeEventListener("pointerdown", closeOutside);
    }, [open]);

    const commit = (next: string) => {
      if (value === undefined) setInternalValue(next);
      if (next !== date) onValueChange?.(next);
    };
    const closeCalendar = () => {
      setOpen(false);
      trigger.current?.focus();
    };

    return (
      <div ref={container}>
        <div className="input-group">
          <input
            {...inputProps}
            ref={(element) => {
              input.current = element;
              if (typeof ref === "function") ref(element);
              else if (ref) ref.current = element;
            }}
            type="text"
            className={error ? `${className} is-invalid` : className}
            dir="ltr"
            autoComplete={inputProps.autoComplete ?? "off"}
            placeholder={inputProps.placeholder ?? labels.placeholder}
            disabled={disabled}
            readOnly={readOnly}
            value={entered?.text ?? formatSolarDateInput(date, locale)}
            aria-invalid={error ? true : inputProps["aria-invalid"]}
            title={error ? labels[error] : inputProps.title}
            onChange={(event) => {
              const text = event.target.value;
              const parsed = parseSolarDateInput(text);
              const next = parsed && allowed(parsed, { min, max }) ? parsed : "";
              const failure = text.trim() && !next ? (parsed ? "range" : "invalid") : null;
              event.target.setCustomValidity(failure ? labels[failure] : "");
              setDraft({ text, wire: next, error: failure });
              commit(next);
            }}
            onBlur={(event) => {
              if (!error) setDraft(null);
              onBlur?.(event);
            }}
            onKeyDown={(event) => {
              if (event.altKey && event.key === "ArrowDown" && !readOnly && !disabled) {
                event.preventDefault();
                setOpen(true);
              }
              onKeyDown?.(event);
            }}
          />
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={disabled || readOnly}
            ref={trigger}
            aria-label={labels.open}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? calendarId : undefined}
            onClick={() => setOpen(!open)}
          >
            <i className="ri-calendar-2-line" aria-hidden="true" />
          </button>
        </div>
        {name && <input type="hidden" name={name} value={date} disabled={disabled} />}
        {open && !disabled && !readOnly && (
          <Popover
            isOpen
            target={trigger}
            container={container}
            placement={locale !== "en" ? "bottom-end" : "bottom-start"}
            trigger="manual"
            fade={false}
            hideArrow
            className="solar-calendar-popover"
            strategy="fixed"
          >
            <SolarCalendar
              id={calendarId}
              selected={date}
              locale={locale}
              bounds={{ min, max }}
              onSelect={(next) => {
                setDraft(null);
                input.current?.setCustomValidity("");
                commit(next);
                closeCalendar();
              }}
              onClose={closeCalendar}
            />
          </Popover>
        )}
      </div>
    );
  },
);

export function SolarDateTimeInput({
  value,
  onValueChange,
  locale = "fa",
  id,
  disabled,
  "aria-describedby": description,
}: {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly locale?: ProductLocale;
  readonly id: string;
  readonly disabled?: boolean;
  readonly "aria-describedby"?: string;
}) {
  const [draft, setDraft] = useState<{ wire: string; day: string; time: string } | null>(null);
  const [date, clock = ""] = value.split("T");
  const { day, time } = draft?.wire === value ? draft : { day: date, time: clock };
  const setParts = (nextDay: string, nextTime: string) => {
    const next = nextDay && nextTime ? `${nextDay}T${nextTime}` : "";
    setDraft({ wire: next, day: nextDay, time: nextTime });
    if (value !== next) onValueChange(next);
  };
  return (
    <div className="d-flex flex-wrap gap-2">
      <div className="flex-grow-1">
        <SolarDateInput
          id={id}
          value={day}
          locale={locale}
          disabled={disabled}
          aria-describedby={description}
          onValueChange={(nextDay) => setParts(nextDay, time)}
        />
      </div>
      <input
        type="time"
        step={60}
        className="form-control w-auto"
        dir="ltr"
        aria-label={copy[locale].time}
        aria-describedby={description}
        disabled={disabled}
        value={time}
        onChange={(event) => setParts(day, event.target.value)}
      />
    </div>
  );
}
