import { useState } from "react";
import { formatEventTime } from "../eventFormat";
import { parseEventTime, timeFormatMessage } from "../eventFormValues";
import PickerField from "./PickerField";

function TimeStep({ label, min, max, value, setValue, initialFocus }) {
  const unit = label.toLowerCase();

  function step(amount) {
    const size = max - min + 1;
    const current = Number(value);
    const start = value && current >= min && current <= max ? current : min;
    setValue(String(min + (start - min + amount + size) % size).padStart(2, "0"));
  }

  return (
    <div className="picker-time-step">
      <label>
        {label}
        <input className="doin-input" type="text" inputMode="numeric" maxLength={2}
          value={value} data-picker-focus={initialFocus ? "" : undefined}
          onChange={(event) => setValue(event.target.value.replace(/\D/g, ""))}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              step(event.key === "ArrowUp" ? 1 : -1);
            }
          }} />
      </label>
      <div className="picker-step-buttons">
        <button type="button" className="picker-icon-button" aria-label={`Decrease ${unit}`}
          onClick={() => step(-1)}>−</button>
        <button type="button" className="picker-icon-button" aria-label={`Increase ${unit}`}
          onClick={() => step(1)}>+</button>
      </div>
    </div>
  );
}

function Clock({ value, choose }) {
  const [time, initialPeriod] = (formatEventTime(parseEventTime(value)) || "9:00 AM").split(" ");
  const [initialHour, initialMinute] = time.split(":");
  const [hour, setHour] = useState(initialHour);
  const [minute, setMinute] = useState(initialMinute);
  const [period, setPeriod] = useState(initialPeriod);
  const selected = hour && minute && parseEventTime(`${hour}:${minute.padStart(2, "0")} ${period}`);

  function confirm(event) {
    if (!selected) return;
    choose(formatEventTime(selected));
    event.currentTarget.closest("dialog").close();
  }

  return (
    <>
      <div className="picker-time-fields" onKeyDown={(event) => {
        if (event.key === "Enter" && event.target.tagName === "INPUT") {
          event.preventDefault();
          confirm(event);
        }
      }}>
        <TimeStep label="Hour" min={1} max={12} value={hour} setValue={setHour} initialFocus />
        <TimeStep label="Minute" min={0} max={59} value={minute} setValue={setMinute} />
      </div>
      <div className="doin-segments picker-period" role="group" aria-label="AM or PM">
        {["AM", "PM"].map((option) => (
          <button key={option} type="button" aria-pressed={option === period}
            onClick={() => setPeriod(option)}>{option}</button>
        ))}
      </div>
      <button className="doin-button doin-button--primary picker-use-time" type="button"
        disabled={!selected} onClick={confirm}>Use time</button>
    </>
  );
}

export default function TimePicker({ value, title, onChange, validationMessage, ...props }) {
  function normalizeTime() {
    const formatted = formatEventTime(parseEventTime(value));
    if (formatted && formatted !== value) onChange(formatted);
  }

  return (
    <PickerField {...props} title={title} value={value} onChange={onChange} onBlur={normalizeTime} icon="time" placeholder="9:30 AM" maxLength={12}
      validationMessage={validationMessage || (value && !parseEventTime(value) ? timeFormatMessage : "")}>
      <Clock value={value} choose={onChange} />
    </PickerField>
  );
}
