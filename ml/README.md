# Geriatric wristband: personalised 14-day baseline pipeline

## Deployed service
`service/` wraps the frozen system (GRU + safety layer, without feedback learning) as a private FastAPI app for the GCA backend; see `docs/ML_BASELINE.md` at the repository root. Run its tests with `pip install -r service/requirements-dev.txt && python -m pytest service/tests`.

## Layout
- `generator/wristsim.py`: versioned synthetic data generator (v0.2.0, calibrated against published studies). Its assumptions are listed in `generator/ASSUMPTIONS.md`.
- `data/main/`: 100 people × 42 days (generate it with the command below)
- `data/shifted/`: 40-person out-of-distribution stress cohort
- `ml_pipeline/PIPELINE.md`: step tracker, problem contract and gate approvals
- `ml_pipeline/01_eda.py`: marimo notebook for steps 1–3 (inspection, EDA, problem definition)
- `ml_pipeline/02_prep.py`: marimo notebook for steps 4–8 (cleaning, windows, sensor health, safety burden, split, features, preprocessing)
- `ml_pipeline/prep.py`: streaming-safe cleaning, context, windows, sensor health, personal baseline (shared by training and deployment)
- `ml_pipeline/safety.py`: fixed NEWS2-aligned safety rules, streaming confirmation and clinician-limit handling (thresholds are placeholders until a clinician reviews them)
- `ml_pipeline/process_cohort.py`: fast cohort processing (same prep code) plus evaluation labels
- `ml_pipeline/evaluate.py`: alert episodes, event matching, budgeted operating points, bootstrap intervals
- `ml_pipeline/models.py`, `dl.py`, `train_dl.py`: detectors A–G (shared thresholds through the transformer and GRU)
- `ml_pipeline/simulate_ops.py`: evaluation-only simulators for clinician review and caregiver feedback
- `ml_pipeline/system_eval.py`: safety-layer tuning and the whole-system view
- `ml_pipeline/03_model.py`: marimo notebook for steps 9–12 (baselines, training, tuning, validation evaluation)
- `ml_pipeline/04_eval.py`: marimo notebook for step 13 (error analysis) and step 14 (the one-time final test; it will refuse to run a second time)
- `ml_pipeline/final_system.py`: the frozen system (GRU + feedback + tuned safety layer)
- `ml_pipeline/test_results.json`: final numbers
- `models/gru.pt`, `models/transformer_pre.pt`: trained weights
- `ml_pipeline/figures/`: EDA figures, each explained in PIPELINE.md

## Reproduce
```bash
pip install numpy pandas scipy matplotlib pyarrow marimo scikit-learn
python generator/wristsim.py --out data/main                      # ~20 s
python generator/wristsim.py --profile shifted --out data/shifted
marimo edit ml_pipeline/01_eda.py                                 # or: python ml_pipeline/01_eda.py
python ml_pipeline/02_prep.py                                     # ~7 min on 2 CPUs; caches data/processed/
python ml_pipeline/process_cohort.py main --minutes && python ml_pipeline/process_cohort.py shifted --minutes
python generator/wristsim.py --n 300 --seed 2024 --prefix X --out data/train_extra && python ml_pipeline/process_cohort.py train_extra
python ml_pipeline/train_dl.py gru transformer_pre                 # ~35 min on 2 CPUs
python ml_pipeline/03_model.py                                    # ~8 min
python ml_pipeline/04_eval.py                                     # step 13 + final test (once)
```
Options: `--interval 30` (seconds, to match your band), `--n`, `--days`, `--seed`.

The detector may read only `device_input.parquet`. Every `truth_*` file and `persons.csv` is for evaluation only.

## Results (synthetic data; see PIPELINE.md for the full write-up)
- Test (20 unseen people): 27/29 events detected (93%) at 0.089 false alerts per person-day. The shared-threshold baseline detects 45%.
- Shifted stress cohort (40 people, noisier sensors): 80% at 0.24 false alerts per person-day. Expect real data to look more like this until the system is calibrated on your band.
- Fixes required before real use are listed under step 16 in PIPELINE.md.
