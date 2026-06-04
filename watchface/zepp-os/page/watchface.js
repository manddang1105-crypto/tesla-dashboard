import * as hmUI from "@zos/ui";
import { Time } from "@zos/sensor";
import { HeartRate } from "@zos/sensor";
import { StepCounter } from "@zos/sensor";
import { Battery } from "@zos/sensor";
import { getDeviceInfo } from "@zos/device";

const { width: DEVICE_WIDTH, height: DEVICE_HEIGHT } = getDeviceInfo();

// Tesla color palette
const COLOR_BG        = 0x0a0a0a;
const COLOR_RED       = 0xe31937;
const COLOR_WHITE     = 0xffffff;
const COLOR_GRAY      = 0x888888;
const COLOR_DARK_GRAY = 0x1a1a1a;
const COLOR_MID_GRAY  = 0x333333;

const time       = new Time();
const heartRate  = new HeartRate();
const step       = new StepCounter();
const battery    = new Battery();

let widgetHour, widgetMinute, widgetSecondArc;
let widgetDate, widgetDay;
let widgetHR, widgetSteps;
let widgetBatteryBar, widgetBatteryText;
let widgetTopBar, widgetBottomBar;

WatchFace({
  onInit() {
    buildBackground();
    buildTopAccent();
    buildTimeDisplay();
    buildDateRow();
    buildSensorRow();
    buildBatteryBar();
    buildBottomAccent();
    startTick();
  },

  onDestroy() {
    time.stop();
    heartRate.stop();
    step.stop();
  }
});

function buildBackground() {
  hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: 0,
    w: DEVICE_WIDTH, h: DEVICE_HEIGHT,
    color: COLOR_BG,
    radius: 0
  });

  // Subtle vertical gradient panels
  hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: DEVICE_HEIGHT * 0.4,
    w: DEVICE_WIDTH, h: 2,
    color: COLOR_MID_GRAY
  });
}

function buildTopAccent() {
  // Tesla red top bar
  widgetTopBar = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: 0,
    w: DEVICE_WIDTH, h: 4,
    color: COLOR_RED
  });

  // Tesla "T" logo area (small indicator)
  hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: 10,
    w: DEVICE_WIDTH, h: 24,
    text: "T E S L A",
    text_size: 11,
    color: COLOR_RED,
    align_h: hmUI.align.CENTER_H
  });
}

function buildTimeDisplay() {
  const timeY = Math.round(DEVICE_HEIGHT * 0.18);

  widgetHour = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: timeY,
    w: DEVICE_WIDTH, h: 90,
    text: "00",
    text_size: 88,
    color: COLOR_WHITE,
    align_h: hmUI.align.CENTER_H
  });

  const colonY = timeY + 14;
  hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: colonY,
    w: DEVICE_WIDTH, h: 80,
    text: ":",
    text_size: 60,
    color: COLOR_RED,
    align_h: hmUI.align.CENTER_H
  });

  widgetMinute = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: timeY + 82,
    w: DEVICE_WIDTH, h: 90,
    text: "00",
    text_size: 88,
    color: COLOR_WHITE,
    align_h: hmUI.align.CENTER_H
  });
}

function buildDateRow() {
  const dateY = Math.round(DEVICE_HEIGHT * 0.62);

  widgetDate = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: dateY,
    w: DEVICE_WIDTH, h: 26,
    text: "-- --- ----",
    text_size: 18,
    color: COLOR_GRAY,
    align_h: hmUI.align.CENTER_H
  });

  widgetDay = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: dateY + 26,
    w: DEVICE_WIDTH, h: 20,
    text: "---",
    text_size: 14,
    color: COLOR_RED,
    align_h: hmUI.align.CENTER_H
  });
}

function buildSensorRow() {
  const rowY = Math.round(DEVICE_HEIGHT * 0.77);
  const colW = Math.round(DEVICE_WIDTH / 2);

  // Heart Rate (left)
  hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: rowY,
    w: colW, h: 16,
    text: "♥ HR",
    text_size: 11,
    color: COLOR_RED,
    align_h: hmUI.align.CENTER_H
  });
  widgetHR = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: rowY + 16,
    w: colW, h: 24,
    text: "--",
    text_size: 20,
    color: COLOR_WHITE,
    align_h: hmUI.align.CENTER_H
  });

  // Divider
  hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: colW - 1, y: rowY,
    w: 1, h: 40,
    color: COLOR_MID_GRAY
  });

  // Steps (right)
  hmUI.createWidget(hmUI.widget.TEXT, {
    x: colW, y: rowY,
    w: colW, h: 16,
    text: "⬆ STEPS",
    text_size: 11,
    color: COLOR_GRAY,
    align_h: hmUI.align.CENTER_H
  });
  widgetSteps = hmUI.createWidget(hmUI.widget.TEXT, {
    x: colW, y: rowY + 16,
    w: colW, h: 24,
    text: "----",
    text_size: 20,
    color: COLOR_WHITE,
    align_h: hmUI.align.CENTER_H
  });
}

function buildBatteryBar() {
  const barY = Math.round(DEVICE_HEIGHT * 0.92);
  const barW = Math.round(DEVICE_WIDTH * 0.6);
  const barX = Math.round((DEVICE_WIDTH - barW) / 2);

  // Background track
  hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: barX, y: barY,
    w: barW, h: 6,
    color: COLOR_DARK_GRAY,
    radius: 3
  });

  // Fill (will be updated dynamically)
  widgetBatteryBar = hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: barX, y: barY,
    w: barW, h: 6,
    color: COLOR_RED,
    radius: 3
  });

  widgetBatteryText = hmUI.createWidget(hmUI.widget.TEXT, {
    x: 0, y: barY - 18,
    w: DEVICE_WIDTH, h: 16,
    text: "--%",
    text_size: 12,
    color: COLOR_GRAY,
    align_h: hmUI.align.CENTER_H
  });
}

function buildBottomAccent() {
  hmUI.createWidget(hmUI.widget.FILL_RECT, {
    x: 0, y: DEVICE_HEIGHT - 4,
    w: DEVICE_WIDTH, h: 4,
    color: COLOR_RED
  });
}

function startTick() {
  const DAYS   = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  const DEVICE_WIDTH_INNER = DEVICE_WIDTH;

  function update() {
    const h   = time.getHours();
    const m   = time.getMinutes();
    const d   = time.getDate();
    const mon = time.getMonth() - 1;
    const dow = time.getDay();

    widgetHour.setProperty(hmUI.prop.TEXT, String(h).padStart(2, "0"));
    widgetMinute.setProperty(hmUI.prop.TEXT, String(m).padStart(2, "0"));
    widgetDate.setProperty(hmUI.prop.TEXT, `${String(d).padStart(2,"0")} ${MONTHS[mon]}`);
    widgetDay.setProperty(hmUI.prop.TEXT, DAYS[dow]);

    const hr = heartRate.getCurrent();
    widgetHR.setProperty(hmUI.prop.TEXT, hr > 0 ? String(hr) : "--");

    const steps = step.getCount();
    widgetSteps.setProperty(hmUI.prop.TEXT,
      steps >= 10000
        ? `${(steps / 1000).toFixed(1)}k`
        : String(steps)
    );

    const bat    = battery.getLevel();
    const batStr = `${bat}%`;
    widgetBatteryText.setProperty(hmUI.prop.TEXT, batStr);

    const barW  = Math.round(DEVICE_WIDTH_INNER * 0.6);
    const barX  = Math.round((DEVICE_WIDTH_INNER - barW) / 2);
    const fillW = Math.max(6, Math.round(barW * bat / 100));
    const fillColor = bat <= 20 ? 0xff4444 : bat <= 50 ? 0xff8c00 : COLOR_RED;
    widgetBatteryBar.setProperty(hmUI.prop.MORE, {
      x: barX, w: fillW, color: fillColor
    });
  }

  update();
  time.addEventListener(Time.MINUTEEND, update);
  heartRate.addEventListener(HeartRate.CURRENT, update);
  step.addEventListener(StepCounter.CHANGE, update);
}
