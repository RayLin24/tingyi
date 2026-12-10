const langSelect = document.querySelector("[data-lang]");
const voiceSelect = document.querySelector("[data-voice]");
const enabledInput = document.querySelector("[data-enabled]");
const duckInput = document.querySelector("[data-duck]");
const duckLabel = document.querySelector("[data-duck-label]");
const subsInput = document.querySelector("[data-subs]");

function fillLanguages(settings) {
  langSelect.replaceChildren();
  TingyiLang.LANGUAGES.forEach((language) => {
    const option = document.createElement("option");
    option.value = language.code;
    option.textContent = language.label;
    langSelect.append(option);
  });
  langSelect.value = settings.targetLang;
}

function fillVoices(settings) {
  const language = TingyiLang.byCode(settings.targetLang);
  voiceSelect.replaceChildren();
  language.voices.forEach((voice) => {
    const option = document.createElement("option");
    option.value = voice.id;
    option.textContent = voice.label;
    voiceSelect.append(option);
  });
  voiceSelect.value = TingyiLang.voiceFor(settings);
}

function show(settings) {
  fillLanguages(settings);
  fillVoices(settings);
  enabledInput.checked = Boolean(settings.enabled);
  duckInput.value = String(settings.duck);
  duckLabel.textContent = `原声 ${settings.duck}%`;
  subsInput.checked = Boolean(settings.subtitles);
}

TingyiSettings.load().then(show);

langSelect.addEventListener("change", async () => {
  const language = TingyiLang.byCode(langSelect.value);
  const settings = await TingyiSettings.save({
    targetLang: language.code,
    voice: language.voices[0].id,
  });
  show(settings);
});

voiceSelect.addEventListener("change", () => {
  TingyiSettings.save({ voice: voiceSelect.value });
});

enabledInput.addEventListener("change", () => {
  TingyiSettings.save({ enabled: enabledInput.checked });
});

duckInput.addEventListener("input", () => {
  duckLabel.textContent = `原声 ${duckInput.value}%`;
});

duckInput.addEventListener("change", () => {
  TingyiSettings.save({ duck: Number(duckInput.value) });
});

subsInput.addEventListener("change", () => {
  TingyiSettings.save({ subtitles: subsInput.checked });
});
