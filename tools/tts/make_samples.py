"""Generate sample auctioneer lines with AI4Bharat Indic Parler-TTS (Apache 2.0), on the CPU.

Usage (from the folder that holds tts-env):
  tts-env\\Scripts\\python ipl-auction-game\\tools\\tts\\make_samples.py OUT_DIR [--only NAME]

Each sample is (file name, speaker, delivery, text). The "description" tells the model
who speaks and how (speed, pitch, expressivity, recording quality).
"""
import os, sys, time
import torch, soundfile as sf
from parler_tts import ParlerTTSForConditionalGeneration
from transformers import AutoTokenizer

OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "tts-samples"
ONLY = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
os.makedirs(OUT, exist_ok=True)

QUALITY = "The recording is of very high quality, with the speaker's voice sounding clear and very close up, with no background noise."
DELIVERY = {
    "calm":   "speaks in a clear, confident and slightly expressive tone, like a professional auctioneer, at a moderate pace with a moderate pitch.",
    "excite": "speaks in a highly expressive, energetic and excited tone, full of happiness, at a fast pace with a slightly high pitch.",
    "tense":  "speaks in a dramatic, suspenseful and expressive tone, slowly and deliberately, with a slightly low pitch.",
    "sold":   "speaks in a very expressive, joyful and triumphant tone, loudly and with energy, at a moderate pace with a high pitch.",
}

INTRO = "Next player up is number four. This is Kagiso Rabada, the fast bowler from South Africa."
SAMPLES = [
    # same line, three voices: pick the one you like
    ("01_mary_intro", "Mary", "calm", INTRO),
    ("02_swapna_intro", "Swapna", "calm", INTRO),
    ("03_meera_intro", "Meera", "calm", INTRO),
    # one voice, different moods
    ("04_mary_open", "Mary", "calm", "Let's open at two crore, please. At two crore, do we have any interest from any of the teams?"),
    ("05_mary_bidding", "Mary", "excite", "Two crore twenty, with Mumbai! Two crore forty, back to Chennai! Two crore sixty, Mumbai comes straight back!"),
    ("06_mary_going", "Mary", "tense", "At five crore and fifty lakh, with the Royals. Is anyone coming in at five crore seventy five? Going once."),
    ("07_mary_sold", "Mary", "sold", "Going three times. Sold! Rishabh Pant to the Lucknow Super Giants, at twenty seven crore. Congratulations!"),
    ("08_mary_moment", "Mary", "calm", "Delhi asks for a moment to think."),
    ("09_swapna_sold", "Swapna", "sold", "Going three times. Sold! Rishabh Pant to the Lucknow Super Giants, at twenty seven crore. Congratulations!"),
]

torch.set_num_threads(max(1, os.cpu_count() or 4))
t0 = time.time()
print("loading model (first run downloads about 3.5 GB)...", flush=True)
model = ParlerTTSForConditionalGeneration.from_pretrained("ai4bharat/indic-parler-tts").to("cpu")
tok = AutoTokenizer.from_pretrained("ai4bharat/indic-parler-tts")
desc_tok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
print(f"model ready in {time.time() - t0:.0f} s", flush=True)

for name, speaker, mood, text in SAMPLES:
    if ONLY and ONLY not in name:
        continue
    path = os.path.join(OUT, name + ".wav")
    if os.path.exists(path):
        print("skip (exists)", name); continue
    desc = f"{speaker} {DELIVERY[mood]} {QUALITY}"
    t = time.time()
    d = desc_tok(desc, return_tensors="pt")
    p = tok(text, return_tensors="pt")
    with torch.inference_mode():
        audio = model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask,
                               prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
    wav = audio.cpu().numpy().squeeze()
    sf.write(path, wav, model.config.sampling_rate)
    print(f"{name}: {len(wav) / model.config.sampling_rate:.1f} s of audio in {time.time() - t:.0f} s", flush=True)

print(f"done in {(time.time() - t0) / 60:.1f} min", flush=True)
