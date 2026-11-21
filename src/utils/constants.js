// Quadro de horários da UFRN: início e fim de cada horário
const class_schedules = {
  M1: { start: "07:00", end: "07:50" },
  M2: { start: "07:50", end: "08:40" },
  M3: { start: "08:55", end: "09:45" },
  M4: { start: "09:45", end: "10:35" },
  M5: { start: "10:50", end: "11:40" },
  M6: { start: "11:40", end: "12:30" },
  T1: { start: "13:00", end: "13:50" },
  T2: { start: "13:50", end: "14:40" },
  T3: { start: "14:55", end: "15:45" },
  T4: { start: "15:45", end: "16:35" },
  T5: { start: "16:50", end: "17:40" },
  T6: { start: "17:40", end: "18:30" },
  N1: { start: "18:45", end: "19:35" },
  N2: { start: "19:35", end: "20:25" },
  N3: { start: "20:35", end: "21:25" },
  N4: { start: "21:25", end: "22:15" },
};
const weekdays = [
  "Segunda",
  "Ter\xe7a",
  "Quarta",
  "Quinta",
  "Sexta",
  "S\xe1bado",
  "Domingo",
];

// Palavras ignoradas nas siglas (mesma lista do campus-app)
const disallowd_words = [
  "para", "por",
  "de", "da", "do", "das", "dos",
  "o", "a", "os", "as",
  "e",
  "às",
  "no", "na", "nos", "nas",
  "em",
  "um", "uma", "uns", "umas",
  "ao", "aos",
  "com",
];
