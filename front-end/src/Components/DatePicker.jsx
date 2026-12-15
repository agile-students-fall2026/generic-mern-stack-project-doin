import { useLayoutEffect, useRef, useState } from "react";
import { dateFormatMessage, isEventDate } from "../eventFormValues";
import Icon from "./Icon";
import PickerField from "./PickerField";

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const earliest = new Date("0001-01-01T00:00:00Z");
const latest = new Date("9999-12-31T00:00:00Z");
const isoDay = (date) => date.toISOString().slice(0, 10);

function localToday() {
  const date = new Date();
  const today = new Date(0);
  today.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return today;
}

function shiftDays(date, amount) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + amount);
  return shifted < earliest ? earliest : shifted > latest ? latest : shifted;
}

function lastDayOfMonth(date) {
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return last.getUTCDate();
}

function shiftMonths(date, amount) {
  const shifted = new Date(date);
  shifted.setUTCMonth(shifted.getUTCMonth() + amount, 1);
  if (shifted < earliest || shifted > latest) return date;
  shifted.setUTCDate(Math.min(date.getUTCDate(), lastDayOfMonth(shifted)));
  return shifted;
}

function Calendar({ value, choose }) {
  const today = localToday();
  const [active, setActive] = useState(() => isEventDate(value) ? new Date(value) : today);
  const activeButton = useRef(null);
  const focusDay = useRef(false);
  const first = new Date(active);
  first.setUTCDate(1);
  const offset = first.getUTCDay();
  const lastDay = lastDayOfMonth(first);
  const month = monthFormat.format(first);

  useLayoutEffect(() => {
    if (focusDay.current) {
      activeButton.current?.focus();
      focusDay.current = false;
    }
  }, [active]);

  function onGridKeyDown(event) {
    const dayOffsets = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: -active.getUTCDay(), End: 6 - active.getUTCDay(),
    };
    let next;
    if (Object.hasOwn(dayOffsets, event.key)) {
      next = shiftDays(active, dayOffsets[event.key]);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      next = shiftMonths(active, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
    } else {
      return;
    }
    event.preventDefault();
    if (Number(next) !== Number(active)) {
      focusDay.current = true;
      setActive(next);
    }
  }

  return (
    <>
      <div className="picker-month-nav">
        <button type="button" className="picker-icon-button" aria-label="Previous month"
          disabled={Number(first) === Number(earliest)} onClick={() => setActive(shiftMonths(active, -1))}>
          <Icon name="next" className="picker-previous" />
        </button>
        <p aria-live="polite">{month}</p>
        <button type="button" className="picker-icon-button" aria-label="Next month"
          disabled={isoDay(first) === "9999-12-01"} onClick={() => setActive(shiftMonths(active, 1))}>
          <Icon name="next" />
        </button>
      </div>
      <table className="picker-calendar" role="grid" aria-label={month} onKeyDown={onGridKeyDown}>
        <thead>
          <tr>{weekdays.map((weekday) => <th key={weekday} scope="col" abbr={weekday}>{weekday.slice(0, 2)}</th>)}</tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.ceil((offset + lastDay) / 7) }, (_, week) => (
            <tr key={week}>
              {weekdays.map((weekday, index) => {
                const day = week * 7 + index - offset + 1;
                if (day < 1 || day > lastDay) return <td key={weekday} />;

                const date = shiftDays(first, day - 1);
                const iso = isoDay(date);
                const isActive = day === active.getUTCDate();
                return (
                  <td key={weekday} aria-selected={iso === value}>
                    <button type="button" className="picker-day" tabIndex={isActive ? 0 : -1}
                      ref={isActive ? activeButton : null} data-picker-focus={isActive ? "" : undefined}
                      aria-current={iso === isoDay(today) ? "date" : undefined}
                      aria-label={dayFormat.format(date)} onClick={(event) => {
                        choose(iso);
                        event.currentTarget.closest("dialog").close();
                      }}>{day}</button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function DatePicker({ value, onChange, ...props }) {
  return (
    <PickerField {...props} title="Choose date" triggerLabel="Open calendar" icon="date"
      placeholder="YYYY-MM-DD" value={value} onChange={onChange} maxLength={10}
      validationMessage={value && !isEventDate(value) ? dateFormatMessage : ""}>
      <Calendar value={value} choose={onChange} />
    </PickerField>
  );
}
