// Doc-layer known-answer test vectors (PROTOCOL §3, §9).
//
// M = bytes 0x00..0x1f, IV = bytes 0x00..0x0b, fixed docs tasks/t-1 and
// settings/settings. The expected values were computed independently with Node
// WebCrypto + Buffer base64url (scratchpad work/S1/tools/kat.mjs), not with
// this module. They are pinned in vitest (src/sync/__tests__/kat.test.ts) and
// recomputed in a browser by runSelfTest() (src/sync/selftest.ts).
//
// The fixed IV is for this test ONLY (an IV is never reused in real seals).
// The doc literals' key order is part of the vector (JSON.stringify order).

export const KAT_MASTER = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
export const KAT_IV = "AAECAwQFBgcICQoL";
export const KAT_AUTH = "n6MR4hGZpSsZGJ1wjrW4QxRMg8wi1YFftC6xnlLwp8A";

export const KAT_TASK = {
  id: "t-1",
  createdAt: "2026-12-04T08:00:00.000Z",
  updatedAt: "2026-12-04T09:30:00.250Z",
  deletedAt: null,
  title: "Taak één: crème brûlée",
  notes: "",
  listId: "list-werk",
  priority: 1,
  due: "2026-12-04",
  dueTime: "10:00",
  estimateMin: 25,
  energy: null,
  recurrence: null,
  checklist: [],
  doneAt: null,
  order: 1,
};

export const KAT_SETTINGS = {
  id: "settings",
  createdAt: "2000-01-01T00:00:00.000Z",
  updatedAt: "2026-12-01T07:15:00.000Z",
  deletedAt: null,
  tabs: ["vandaag", "week", "planning", "taken"],
  sidePanel: "auto",
  theme: { base: "ruimte", palette: "aurora", custom: ["#9B8CFF", "#5DE4F0"], textScale: 1 },
  wake: "06:15",
  sleep: "22:30",
  morningPlan: { enabled: true, time: "07:30" },
  focusMinutes: 50,
  breakMinutes: 10,
  winddown: { enabled: false, remind: false },
  notify: { enabled: false, prep: true, start: true, timer: true, morning: true },
  energy: null,
  onboarded: false,
};

export type KatDoc = { coll: "tasks" | "settings"; doc: { id: string; updatedAt: string }; k: string; aad: string; blob: string };

export const KAT_DOCS: readonly KatDoc[] = [
  {
    coll: "tasks",
    doc: KAT_TASK,
    k: "WFBB7ssCAUtjCMz3zvXvFSxUNe4pLQRy",
    aad: "orbit2/v1|1|WFBB7ssCAUtjCMz3zvXvFSxUNe4pLQRy|2026-12-04T09:30:00.250Z",
    blob:
      "1.AAECAwQFBgcICQoL4gGrpi4ZRny4UUs7J1SXfTaFHIHLRq-Mt9q29o60z3oOVQ4lbpTDkdLiuKY7kiMQOBD5RIoKrGKVGIK9hgESt5oftMtEFIHWE9L_8-m5cbcHWrFO0ZmdMVMFZ2oHOQQg2HtrLz3Ojr3yI4DWuyfRZGEJJJXWktCaXyOsvGJZUuYloIhs-ANIcERWRu0zAzallyWTYkBkqoqkxha4QSULIY6C-9r4kIxicgaPJmZdxFeRRxuOnvPzWGNlCvSnbhSFB8vZBiXjwCP7tyMHbE2n2qoUFjFzY_1Q272fG_jF4nGf4WGnI1a1JFNsgog0eb40iVcHLHDX83P1cOwK_NgocV-tNoks94me3kM9mWvx2XgoOjkPHgIqe32sIEucIjV_MyCR2TX9UcsSz8ap0iZe8XLWkckGx9S-8VKs_91G4aR_Df-v6ElO2AP82sZwjvJcNI6Jbn4xxjtqBYMXww",
  },
  {
    coll: "settings",
    doc: KAT_SETTINGS,
    k: "hASL0ug8nzyRlaXLCNNkljon6h5iFB8v",
    aad: "orbit2/v1|1|hASL0ug8nzyRlaXLCNNkljon6h5iFB8v|2026-12-01T07:15:00.000Z",
    blob:
      "1.AAECAwQFBgcICQoL4gGrpi4ZQXi_TlF3bAXRcy6aHNLURvzK4c2lp8fi2GEFUwliJvfUwY2h_vNt5XoDMB_7QO4KuWiUBYi84h8SvZp1rNdWT8GCQvy4u4q4I-lEHOQYpsCOOVwHYwwBLQ8hxXFqSyPLgbydO5zE8XKNMU9ObPbG1YaRXiqk0TQPAfw8qcZ6-CNIc1xUvx_S3Dnx0yeAxsol7d2j0b4hAcTSKM3At935g8s9ckjMby8RimPOESGD2KyBVWRzEvvqKQebUYjZWnX-xzT_pngfLV7pmb0EUSlrM7oJhP_XCObKoiTRqDe3MxHbb1980t1kKawimwRQcybd7SWmRq9doNd5XDvRJpAi9tm0_gUc0GuWmy8wM21ZPwQoYmr8fxSCazUyPD6YlyP9ApVNnZjnl3dZvy3ovMcegYniriDo_8sK-adhT7Su_X1Hy0_k0cAvklLznZeiAPCGh15pkz3kQiqPfWQQZqcmktHRTixb0JFOhB6dD-cnrVhPOhJzsHaEcP1uafjuMgwokwwd_eLuRORwo2tqR3XFQREc4P5Pjp8QfSrSndpYZLhp2iGey2v3xhlw4G-GlBzDKYqeqsCDrKEUXXmvY6xZaHfz1A37PEnyAzaYisGF4lhycG-8MrXWgW4mNC9FU6eXEJQEEjzTqUI9DxgYPLZdSB9D-s3eFUauPMzuTXOMU2rL2lsXyMyWTxmD8Ezn1uJypkuXR4zjH922cGDmWWkTzlgReWexQLwdqAhypB4O9OSgJLeEnTU",
  },
];
