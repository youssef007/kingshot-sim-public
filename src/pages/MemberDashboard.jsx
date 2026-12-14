import React, { useState, useEffect, useRef, memo, useMemo } from "react";

import { auth, db } from "../firebase";
import {
  collection,
  query,
  where,
  getDocs,
  setDoc,
  doc,
  getDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import {
  signOut,
  onAuthStateChanged,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  deleteUser,
} from "firebase/auth";
import { useNavigate } from "react-router-dom";
import HelpButton from "../components/HelpButton";


// ===================== shared game helpers =====================

// troop power values (same as chief)
const TROOP_POWER = {
  infantry: { 1: 12, 2: 16, 3: 24, 4: 36, 5: 52, 6: 80, 7: 112, 8: 152, 9: 200, 10: 260 },
  archer:   { 1: 10, 2: 14, 3: 22, 4: 35, 5: 50, 6: 78, 7: 109, 8: 148, 9: 195, 10: 253 },
  cavalry:  { 1: 11, 2: 15, 3: 23, 4: 35, 5: 51, 6: 79, 7: 111, 8: 151, 9: 197, 10: 255 },
};

// number -> roman numerals I..X
const toRomanNumeral = (num) => {
  const romanMap = [
    { value: 10, numeral: "X" },
    { value: 9, numeral: "IX" },
    { value: 5, numeral: "V" },
    { value: 4, numeral: "IV" },
    { value: 1, numeral: "I" },
  ];
  let result = "";
  let n = num;
  for (const { value, numeral } of romanMap) {
    while (n >= value) {
      result += numeral;
      n -= value;
    }
  }
  return result;
};

// "2025-10-09T12:34" -> "09 Oct. 2025 12:34 UTC"/local
const formatDate = (isoDate, utc = false) => {
  if (!isoDate) return "Not set";
  try {
    const date = new Date(isoDate);
    if (isNaN(date.getTime())) return "Invalid date";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const day = String(utc ? date.getUTCDate() : date.getDate()).padStart(2, "0");
    const month = months[utc ? date.getUTCMonth() : date.getMonth()];
    const year = utc ? date.getUTCFullYear() : date.getFullYear();
    const hours = String(utc ? date.getUTCHours() : date.getHours()).padStart(2, "0");
    const minutes = String(utc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, "0");
    if (utc) {
      return `${day} ${month}. ${year} ${hours}:${minutes} UTC`;
    }
    const timeZone = date
      .toLocaleString("en-US", { timeZoneName: "short" })
      .split(" ")
      .pop();
    return `${day} ${month}. ${year} ${hours}:${minutes} ${timeZone}`;
  } catch (error) {
    console.error("Error formatting date:", error);
    return "Invalid date";
  }
};

// parse the "infantry:10:123,archer:8:456" string from Firestore
const parseTroops = (troopsStr) => {
  const troops = {
    infantry: {},
    cavalry: {},
    archer: {},
  };
  for (let tier = 1; tier <= 10; tier++) {
    troops.infantry[tier] = 0;
    troops.cavalry[tier] = 0;
    troops.archer[tier] = 0;
  }
  if (typeof troopsStr === "string" && troopsStr.trim() !== "") {
    troopsStr
      .split(",")
      .filter((entry) => entry.trim() !== "")
      .forEach((entry) => {
        const [type, tierStr, countStr] = entry.split(":");
        const tier = parseInt(tierStr, 10);
        const count = parseInt(countStr, 10);
        if (
          ["infantry", "cavalry", "archer"].includes(type) &&
          tier >= 1 &&
          tier <= 10 &&
          !isNaN(count) &&
          count >= 0
        ) {
          troops[type][tier] = count;
        }
      });
  }
  return troops;
};

const calculateTotalTroops = (troopsData) => {
  try {
    let total = 0;
    ["infantry", "cavalry", "archer"].forEach((type) => {
      Object.values(troopsData[type]).forEach((count) => {
        total += Number(count) || 0;
      });
    });
    return total;
  } catch (err) {
    console.error("Error calculating total troops:", err);
    return 0;
  }
};

const calculateTroopsByType = (troopsData) => {
  try {
    const totals = { infantry: 0, cavalry: 0, archer: 0 };
    ["infantry", "cavalry", "archer"].forEach((type) => {
      totals[type] = Object.values(troopsData[type]).reduce(
        (sum, count) => sum + (Number(count) || 0),
        0
      );
    });
    return totals;
  } catch (err) {
    console.error("Error calculating troops by type:", err);
    return { infantry: 0, cavalry: 0, archer: 0 };
  }
};

const calculateTroopPower = (troopsData) => {
  try {
    let totalPower = 0;
    ["infantry", "cavalry", "archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        const count = Number(troopsData[type][tier]) || 0;
        const power = TROOP_POWER[type][tier] || 0;
        totalPower += count * power;
      }
    });
    return totalPower;
  } catch (err) {
    console.error("Error calculating troop power:", err);
    return 0;
  }
};

// ===================== small UI helpers (same look as chief) =====================

const Card = ({ children, className = "" }) => (
  <div
    className={`bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full ${className}`}
  >
    {children}
  </div>
);

const TableWrap = ({ children }) => (
  <div className="overflow-x-auto -mx-2 sm:mx-0">
    <div className="min-w-[640px] sm:min-w-0 px-2 sm:px-0">{children}</div>
  </div>
);

// ===================== TroopsTab component (same as chief) =====================

const TroopsTab = memo(function TroopsTab({
  initialTroopsData,
  initialMarches,
  initialReinforcementCapacity,
  initialMarchCapacity,
  initialRallyCapacity,
  setMessage,
  onSaveTroops,
  onSaveUserData,
  calculateTotalTroops,
  calculateTroopPower,
  calculateTroopsByType,
  toRomanNumeral,
}) {
  const [editTroops, setEditTroops] = useState(initialTroopsData);
  const [editMarches, setEditMarches] = useState(initialMarches);
  const [editReinfCap, setEditReinfCap] = useState(initialReinforcementCapacity);
  const [editMarchCap, setEditMarchCap] = useState(initialMarchCapacity);
  const [editRallyCap, setEditRallyCap] = useState(initialRallyCapacity);

  // sync down if parent props change
  useEffect(() => {
    setEditTroops(initialTroopsData);
  }, [initialTroopsData]);

  useEffect(() => {
    setEditMarches(initialMarches);
  }, [initialMarches]);

  useEffect(() => {
    setEditReinfCap(initialReinforcementCapacity);
  }, [initialReinforcementCapacity]);

  useEffect(() => {
    setEditMarchCap(initialMarchCapacity);
  }, [initialMarchCapacity]);

  useEffect(() => {
    setEditRallyCap(initialRallyCapacity);
  }, [initialRallyCapacity]);

  // refs per-input so we can restore caret without losing focus
  const inputRefs = useRef({});
  const marchesRef = useRef(null);
  const reinfCapRef = useRef(null);
  const marchCapRef = useRef(null);
  const rallyCapRef = useRef(null);

  const handleResetTroops = () => {
    const zeroData = {
      infantry: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
      cavalry:  { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
      archer:   { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    };
    setEditTroops(zeroData);
    setMessage("✅ Troops reset locally (not yet saved).");
  };

  const handleSubmitTroops = async (e) => {
    e.preventDefault();
    await onSaveTroops(editTroops);
  };

  const handleSubmitUserData = async (e) => {
    e.preventDefault();
    await onSaveUserData({
      marches: editMarches,
      reinforcementCapacity: editReinfCap,
      marchCapacity: editMarchCap,
      rallyCapacity: editRallyCap,
    });
  };

  return (
    <div className="w-full space-y-6">
      {/* Troops grid */}
      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form onSubmit={handleSubmitTroops}>
          <h3 className="text-lg sm:text-xl font-semibold mb-3 flex items-center">
            Manage Troops (Total {calculateTotalTroops(editTroops)} troops, Power {calculateTroopPower(editTroops)})
            <HelpButton
              title="How to view your troops in-game"
              steps={[
                {
                  img: "/help/step1_profile.jpg",
                  caption: "Tap your profile picture (top left corner).",
                },
                {
                  img: "/help/step2_squad.jpg",
                  caption: "Tap the Squad button to open troop menu.",
                },
                {
                  img: "/help/step3_troops.jpg",
                  caption: "Here you can view your troops by tier and type.",
                },
              ]}
            />
          </h3>


          <div className="overflow-x-auto -mx-2 sm:mx-0">
            <div className="min-w-[640px] sm:min-w-0 px-2 sm:px-0">
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 mb-3">
                <thead>
                  <tr>
                    <th className="p-2">Tier</th>
                    <th className="p-2">Infantry</th>
                    <th className="p-2">Cavalry</th>
                    <th className="p-2">Archer</th>
                  </tr>
                </thead>

                <tbody>
                  {[1,2,3,4,5,6,7,8,9,10].map((tier) => (
                    <tr key={`tier-${tier}`} className="border-t">
                      <td className="p-2">{toRomanNumeral(tier)}</td>

                      {["infantry", "cavalry", "archer"].map((type) => {
                        const refKey = `${type}-${tier}`;
                        if (!inputRefs.current[refKey]) {
                          inputRefs.current[refKey] = React.createRef();
                        }
                        const currentVal = editTroops[type][tier] ?? 0;

                        return (
                          <td key={refKey} className="p-2">
                            <input
                              ref={inputRefs.current[refKey]}
                              type="number"
                              inputMode="numeric"
                              min="0"
                              className="border p-2 rounded-lg w-full"
                              value={currentVal === 0 ? String(currentVal) : currentVal}
                              onFocus={(e) => {
                                if (e.target.value === "0") {
                                  e.target.value = "";
                                }
                                requestAnimationFrame(() => {
                                  const el = inputRefs.current[refKey]?.current;
                                  if (el) {
                                    const len = el.value.length;
                                    el.setSelectionRange(len, len);
                                  }
                                });
                              }}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                if (
                                  raw === "" ||
                                  isNaN(parseInt(raw, 10)) ||
                                  parseInt(raw, 10) < 0
                                ) {
                                  // snap back to 0
                                  e.target.value = "0";
                                  setEditTroops((prev) => ({
                                    ...prev,
                                    [type]: {
                                      ...prev[type],
                                      [tier]: 0,
                                    },
                                  }));
                                }
                              }}
                              onChange={(e) => {
                                const rawVal = e.target.value;
                                const cursorPos = e.target.selectionStart;
                                const parsed = parseInt(rawVal, 10);

                                setEditTroops((prev) => ({
                                  ...prev,
                                  [type]: {
                                    ...prev[type],
                                    [tier]:
                                      isNaN(parsed) || parsed < 0
                                        ? 0
                                        : parsed,
                                  },
                                }));

                                // keep focus + caret stable
                                requestAnimationFrame(() => {
                                  const el = inputRefs.current[refKey]?.current;
                                  if (el && document.activeElement !== el) {
                                    el.focus({ preventScroll: true });
                                  }
                                  if (el && cursorPos != null) {
                                    try {
                                      const pos =
                                        rawVal === "" || rawVal === "0"
                                          ? Math.min(
                                              cursorPos,
                                              (el.value || "").length
                                            )
                                          : cursorPos;
                                      el.setSelectionRange(pos, pos);
                                    } catch {}
                                  }
                                });
                              }}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}

                  <tr className="border-t font-semibold">
                    <td className="p-2">Total</td>
                    <td className="p-2">
                      {calculateTroopsByType(editTroops).infantry}
                    </td>
                    <td className="p-2">
                      {calculateTroopsByType(editTroops).cavalry}
                    </td>
                    <td className="p-2">
                      {calculateTroopsByType(editTroops).archer}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleResetTroops}
              className="bg-red-600 text-white rounded-lg py-2 hover:bg-red-700 transition w-full"
            >
              Reset Troops
            </button>

            <button
              type="submit"
              className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition w-full"
            >
              Save Troops
            </button>
          </div>
        </form>
      </div>

      {/* marches / caps form */}
      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form
          onSubmit={handleSubmitUserData}
          className="flex flex-col gap-3"
        >
          <h3 className="text-lg sm:text-xl font-semibold">
            Update Marches and Capacities
          </h3>

          {/* marches */}
          <div>
            <p className="text-xs sm:text-sm text-gray-600 mb-1 flex items-center">
              Number of marches available for troop movements.
              <HelpButton
                title="How to check your number of marches in-game"
                steps={[
                  {
                    img: "/help/step1_profile.jpg",
                    caption: "Tap your profile picture (top left corner).",
                  },
                  {
                    img: "/help/step2_squad.jpg",
                    caption: "Tap the Squad button to open the troop screen.",
                  },
                  {
                    img: "/help/step3_marches.jpg",
                    caption: "You can see your number of available marches here on the troop screen.",
                  },
                ]}
              />
            </p>

            <input
              ref={marchesRef}
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editMarches}
              onFocus={(e) => {
                if (e.target.value === "0") e.target.value = "";
                requestAnimationFrame(() => {
                  const el = marchesRef.current;
                  if (el) {
                    const len = el.value.length;
                    el.setSelectionRange(len, len);
                  }
                });
              }}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                if (
                  raw === "" ||
                  isNaN(parseInt(raw, 10)) ||
                  parseInt(raw, 10) < 0
                ) {
                  setEditMarches(0);
                  e.target.value = "0";
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                const pos = e.target.selectionStart;
                const parsed = parseInt(raw, 10);
                setEditMarches(isNaN(parsed) || parsed < 0 ? 0 : parsed);
                requestAnimationFrame(() => {
                  const el = marchesRef.current;
                  if (el && document.activeElement !== el)
                    el.focus({ preventScroll: true });
                  if (el && pos != null) {
                    const p = raw === "" ? 0 : pos;
                    el.setSelectionRange(p, p);
                  }
                });
              }}
            />
          </div>

          {/* reinforcement cap */}
          <div>
            <p className="text-xs sm:text-sm text-gray-600 mb-1 flex items-center">
              Maximum number of troops that can be received as reinforcement.
              <HelpButton
                title="How to check your reinforcement capacity in-game"
                steps={[
                  {
                    img: "/help/step1_embassy_reinforce.jpg",
                    caption: "Tap your Embassy building, then tap the Reinforcements button to open the reinforcement screen.",
                  },
                  {
                    img: "/help/step2_reinforce_capacity.jpg",
                    caption: "Here you can see your reinforcement capacity on the reinforcement screen as highlighted here.",
                  },
                ]}
              />
            </p>

            <input
              ref={reinfCapRef}
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editReinfCap}
              onFocus={(e) => {
                if (e.target.value === "0") e.target.value = "";
                requestAnimationFrame(() => {
                  const el = reinfCapRef.current;
                  if (el) {
                    const len = el.value.length;
                    el.setSelectionRange(len, len);
                  }
                });
              }}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                if (
                  raw === "" ||
                  isNaN(parseInt(raw, 10)) ||
                  parseInt(raw, 10) < 0
                ) {
                  setEditReinfCap(0);
                  e.target.value = "0";
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                const pos = e.target.selectionStart;
                const parsed = parseInt(raw, 10);
                setEditReinfCap(isNaN(parsed) || parsed < 0 ? 0 : parsed);
                requestAnimationFrame(() => {
                  const el = reinfCapRef.current;
                  if (el && document.activeElement !== el)
                    el.focus({ preventScroll: true });
                  if (el && pos != null) {
                    el.setSelectionRange(pos, pos);
                  }
                });
              }}
            />
          </div>

          {/* march cap */}
          <div>
            <p className="text-xs sm:text-sm text-gray-600 mb-1 flex items-center">
              Maximum number of troops that can be sent in a single march.
              <HelpButton
                title="How to check your march capacity in-game"
                steps={[
                  {
                    img: "/help/step1_rally_terror.jpg",
                    caption: "Tap on a nearby Terror or Beast and press the Rally button to start setting up a rally.",
                  },
                  {
                    img: "/help/step2_march_capacity.jpg",
                    caption: "Your March Capacity is displayed here in the rally setup window.",
                  },
                ]}
              />
            </p>

            <input
              ref={marchCapRef}
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editMarchCap}
              onFocus={(e) => {
                if (e.target.value === "0") e.target.value = "";
                requestAnimationFrame(() => {
                  const el = marchCapRef.current;
                  if (el) {
                    const len = el.value.length;
                    el.setSelectionRange(len, len);
                  }
                });
              }}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                if (
                  raw === "" ||
                  isNaN(parseInt(raw, 10)) ||
                  parseInt(raw, 10) < 0
                ) {
                  setEditMarchCap(0);
                  e.target.value = "0";
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                const pos = e.target.selectionStart;
                const parsed = parseInt(raw, 10);
                setEditMarchCap(isNaN(parsed) || parsed < 0 ? 0 : parsed);
                requestAnimationFrame(() => {
                  const el = marchCapRef.current;
                  if (el && document.activeElement !== el)
                    el.focus({ preventScroll: true });
                  if (el && pos != null) {
                    el.setSelectionRange(pos, pos);
                  }
                });
              }}
            />
          </div>

          <button
            type="submit"
            className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
          >
            Update
          </button>
        </form>
      </div>
    </div>
  );
});

// ===================== MemberDashboard main =====================

export default function MemberDashboard() {
  const navigate = useNavigate();

  // alliance / user data
  const [alliance, setAlliance] = useState(null);
  const [eventDate, setEventDate] = useState("");

  // user stats
  const [ingameName, setIngameName] = useState("");
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [eventParticipation, setEventParticipation] = useState(false);
  const [marches, setMarches] = useState(0);
  const [reinforcementCapacity, setReinforcementCapacity] = useState(0);
  const [marchCapacity, setMarchCapacity] = useState(0);
  const [rallyCapacity, setRallyCapacity] = useState(0);

  // troops
  const [troopsData, setTroopsData] = useState({
    infantry: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    cavalry:  { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    archer:   { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
  });

  // auth / ui state
  const [activeTab, setActiveTab] = useState("home");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  // profile edit UI
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [newName, setNewName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const newNameRef = useRef(null);

  // join-alliance fallback
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [newKey, setNewKey] = useState("");

  // error
  const [error, setError] = useState(null);

  // reinforcements
  const [reinforcementAssignments, setReinforcementAssignments] = useState(null);
  const [selectedAssignment, setSelectedAssignment] = useState(null);

  const [showEqualizeWarning, setShowEqualizeWarning] = useState(false);
  const [warningAssignment, setWarningAssignment] = useState(null);

  // Hero-buff reminder
  const [hideHeroBuffNotice, setHideHeroBuffNotice] = useState(false);

  // Reset hero notice when switching to Reinforcements tab
  useEffect(() => {
    if (activeTab === 'reinforcements') {
      setHideHeroBuffNotice(false);
    }
  }, [activeTab]);

  // Computed flags for strict all marches evenly split
  const { usedAllMarches, areAllWithin10, perMarch, total, used } = useMemo(() => {
    const assigns = reinforcementAssignments?.assignments;
    const mySends = assigns?.filter((a) => a.senderId === auth.currentUser?.uid) || [];
    
    // Read planned march count from local state
    const plannedMarches = Number(marches) || 0;
    
    // Must have used ALL planned marches (strict)
    const usedAll = plannedMarches > 0 && mySends.length === plannedMarches;
    
    let within10 = false;
    let commonPerMarch = 0;
    let totalTroops = 0;
    const usedCount = mySends.length;
    
    if (usedAll && usedCount >= 2) {
      const amounts = mySends.map((m) => Number(m.troopsSent) || 0);
      // Check all pairs differ by at most 10
      within10 = amounts.every((amt, i) =>
        amounts.every((other, j) => i === j || Math.abs(amt - other) <= 10)
      );
      totalTroops = amounts.reduce((s, x) => s + x, 0);
      
      // Prefer the most common amount for clarity
      const freq = {};
      amounts.forEach((x) => (freq[x] = (freq[x] || 0) + 1));
      const mostCommon = Number(Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0]);
      commonPerMarch = Number.isFinite(mostCommon) ? mostCommon : Math.round(totalTroops / usedCount);
    }
    
    return {
      usedAllMarches: usedAll,
      areAllWithin10: within10,
      perMarch: commonPerMarch,
      total: totalTroops,
      used: usedCount,
    };
  }, [reinforcementAssignments?.assignments, marches, auth.currentUser?.uid]);

  

  // keep focus in name field when showing Edit Profile
  useEffect(() => {
    if (showEditProfile) {
      setNewName(ingameName || "");
      setCurrentPassword("");
      setNewPassword("");

      // focus + put caret at end (mobile-friendly)
      requestAnimationFrame(() => {
        const el = newNameRef.current;
        if (el) {
          el.focus({ preventScroll: true });
          const len = el.value.length;
          try {
            el.setSelectionRange(len, len);
          } catch {}
        }
      });
    }
  }, [showEditProfile, ingameName]);

  // on mount: validate auth, load user, alliance, assignments
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setMessage("❌ Please log in");
        setLoading(false);
        navigate("/login");
        return;
      }

      try {
        // get this user's doc
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        if (!userSnap.exists()) {
          setMessage("❌ User data not found");
          setLoading(false);
          navigate("/register");
          return;
        }

        const data = userSnap.data();

        // if user somehow is chief or leader, bounce them
        if (data.role === "chief") {
          navigate("/chief-dashboard");
          return;
        } else if (data.role === "leader") {
          navigate("/leader-dashboard");
          return;
        }

        setIngameName(data.ingameName || "");
        setX(data.x || 0);
        setY(data.y || 0);
        setEventParticipation(data.eventParticipation || false);
        setMarches(data.marches || 0);
        setReinforcementCapacity(data.reinforcementCapacity || 0);
        setMarchCapacity(data.marchCapacity || 0);
        setRallyCapacity(data.rallyCapacity || 0);
        setTroopsData(parseTroops(data.troopsData));

        if (!data.allianceId) {
          // not in an alliance
          setMessage(
            "❌ You are not a member of any alliance. Enter a key to join or delete your account."
          );
          setShowKeyInput(true);
          setLoading(false);
          return;
        }

        // validate their memberKey still exists
        const myKeyQ = query(
          collection(db, "memberKeys"),
          where("usedBy", "==", user.uid)
        );
        const myKeySnap = await getDocs(myKeyQ);
        if (myKeySnap.empty) {
          setMessage(
            "❌ Your alliance key has been deleted. Please enter a new key, log out, or delete your account."
          );
          setShowKeyInput(true);
          setLoading(false);
          return;
        }

        const myKeyDoc = myKeySnap.docs[0];
        const myKeyData = myKeyDoc.data();
        if (
          myKeyData.allianceId !== data.allianceId ||
          !myKeyData.used
        ) {
          setMessage(
            "❌ Your alliance key is invalid. Please enter a new key, log out, or delete your account."
          );
          setShowKeyInput(true);
          setLoading(false);
          return;
        }

        // load alliance
        const allianceRef = doc(db, "alliances", data.allianceId);
        const allianceSnap = await getDoc(allianceRef);
        if (allianceSnap.exists()) {
          setAlliance(allianceSnap.data());
          setEventDate(allianceSnap.data().eventDate || "");
        } else {
          setAlliance({ allianceName: "Alliance Not Found" });
        }

        // load reinforcement assignments for this alliance
        const raRef = doc(
          db,
          `alliances/${data.allianceId}/reinforcementAssignments`,
          "current"
        );
        const raSnap = await getDoc(raRef);
        if (raSnap.exists()) {
          setReinforcementAssignments(raSnap.data());
        }

        setLoading(false);
      } catch (err) {
        console.error("Error loading member dashboard:", err);
        setError(`Error loading data: ${err.message}`);
        setLoading(false);
      }
    });

    return () => unsub();
  }, [navigate]);

  // join alliance using a key
  const handleJoinAlliance = async () => {
    if (!newKey) {
      setMessage("❌ Please enter a key");
      return;
    }

    try {
      const keyQ = query(
        collection(db, "memberKeys"),
        where("key", "==", newKey)
      );
      const keySnap = await getDocs(keyQ);
      if (keySnap.empty) {
        setMessage("❌ Invalid key");
        return;
      }

      const keyDoc = keySnap.docs[0];
      const keyData = keyDoc.data();
      if (keyData.used) {
        setMessage("❌ Key already used");
        return;
      }

      // update user with alliance + role
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        allianceId: keyData.allianceId,
        role: keyData.role,
        updatedAt: new Date(),
      });

      // mark key as used
      await updateDoc(doc(db, "memberKeys", keyDoc.id), {
        used: true,
        usedBy: auth.currentUser.uid,
      });

      // load alliance info into state
      const allianceRef = doc(db, "alliances", keyData.allianceId);
      const allianceSnap = await getDoc(allianceRef);
      if (allianceSnap.exists()) {
        setAlliance(allianceSnap.data());
        setEventDate(allianceSnap.data().eventDate || "");
      }

      // grab assignments
      const raRef = doc(
        db,
        `alliances/${keyData.allianceId}/reinforcementAssignments`,
        "current"
      );
      const raSnap = await getDoc(raRef);
      if (raSnap.exists()) {
        setReinforcementAssignments(raSnap.data());
      }

      setMessage("✅ Joined alliance successfully!");
      setShowKeyInput(false);
    } catch (err) {
      setMessage("Error: " + err.message);
    }
  };

  // delete account entirely
  const handleDeleteAccount = async () => {
    try {
      const uid = auth.currentUser.uid;
      const userRef = doc(db, "users", uid);

      await deleteDoc(userRef);
      await deleteUser(auth.currentUser); // this requires recent login in Firebase
      setMessage("✅ Account deleted successfully");
      navigate("/login");
    } catch (err) {
      if (err.code === "auth/requires-recent-login") {
        setMessage("❌ Please log in again to delete your account");
      } else {
        setMessage("Error: " + err.message);
      }
    }
  };

  // toggle participation checkbox
  const handleParticipationToggle = async (checked) => {
    setEventParticipation(checked);
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        eventParticipation: checked,
      });
      setMessage(
        `✅ Event participation ${checked ? "confirmed" : "canceled"}!`
      );
    } catch (err) {
      setMessage("Error: " + err.message);
    }
  };

  // save coords
  const handleSaveCoordinates = async (e) => {
    e.preventDefault();
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        x: parseInt(x, 10),
        y: parseInt(y, 10),
        updatedAt: new Date(),
      });
      setMessage("✅ Coordinates saved");
    } catch (err) {
      console.error("Error saving coordinates:", err);
      setMessage("Error: " + err.message);
    }
  };

  // update profile (name / password)
  const handleUpdateProfile = async ({
    name,
    currentPassword,
    newPassword,
  }) => {
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    if (!currentPassword && newPassword) {
      setMessage("❌ Current password required to change password");
      return;
    }

    try {
      const user = auth.currentUser;

      if (newPassword) {
        const credential = EmailAuthProvider.credential(
          user.email,
          currentPassword
        );
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
      }

      if (name && name.trim() !== "") {
        const userRef = doc(db, "users", user.uid);
        await updateDoc(userRef, { ingameName: name.trim() });
        setIngameName(name.trim());
      }

      setShowEditProfile(false);
      setMessage("✅ Profile updated");
    } catch (err) {
      console.error("Profile update error:", err);
      setMessage("Error: " + err.message);
    }
  };

  // logout
  const handleLogout = async () => {
    try {
      await signOut(auth);
      setMessage("✅ Logged out successfully");
      navigate("/login");
    } catch (err) {
      console.error("Logout error:", err);
      setMessage("Error: " + err.message);
    }
  };

  // saving troops (called from TroopsTab onSaveTroops)
  const saveTroopsToDB = async (newTroopsData) => {
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }

    const troopsStrParts = [];
    ["infantry", "cavalry", "archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        const count = newTroopsData[type][tier];
        if (count > 0) {
          troopsStrParts.push(`${type}:${tier}:${count}`);
        }
      }
    });

    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        troopsData: troopsStrParts.join(","),
        updatedAt: new Date(),
      });

      // sync local parent state so other tabs stay current
      setTroopsData(newTroopsData);
      setMessage("✅ Troops saved successfully!");
    } catch (err) {
      console.error("Error saving troops:", err);
      setMessage("Error: " + err.message);
    }
  };

  // saving marches/caps (called from TroopsTab onSaveUserData)
  const saveUserCapsToDB = async ({
    marches,
    reinforcementCapacity,
    marchCapacity,
    rallyCapacity,
  }) => {
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    if (
      marches < 0 ||
      reinforcementCapacity < 0 ||
      marchCapacity < 0 ||
      rallyCapacity < 0
    ) {
      setMessage("❌ Values cannot be negative");
      return;
    }

    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        marches: parseInt(marches, 10),
        reinforcementCapacity: parseInt(reinforcementCapacity, 10),
        marchCapacity: parseInt(marchCapacity, 10),
        rallyCapacity: parseInt(rallyCapacity, 10),
        updatedAt: new Date(),
      });

      // reflect locally
      setMarches(marches);
      setReinforcementCapacity(reinforcementCapacity);
      setMarchCapacity(marchCapacity);
      setRallyCapacity(rallyCapacity);

      setMessage("✅ User data updated successfully!");
    } catch (err) {
      console.error("Error updating user data:", err);
      setMessage("Error: " + err.message);
    }
  };

  // ===================== render states =====================

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-6">
        <h2 className="text-xl sm:text-2xl font-bold mb-6">Error</h2>
        <p className="text-center mb-4">{error}</p>
        <button
          onClick={handleLogout}
          className="bg-red-600 text-white rounded-lg py-2 px-3 hover:bg-red-700 transition"
        >
          Logout
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-6">
        <p>Loading...</p>
      </div>
    );
  }

  // If not in an alliance / invalid key, show the "join alliance" screen
  if (showKeyInput) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-3 sm:p-4 w-full max-w-screen-sm sm:max-w-2xl mx-auto">
        <h2 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-center">
          Join an Alliance
        </h2>

        {message && (
          <p className="text-center mb-4 text-sm sm:text-base">{message}</p>
        )}

        <Card className="max-w-md">
          <div className="flex flex-col gap-3">
            <input
              type="text"
              placeholder="Enter alliance key"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              className="border p-2 rounded-lg"
            />
            <button
              onClick={handleJoinAlliance}
              className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition w-full"
            >
              Join Alliance
            </button>
            <button
              onClick={handleLogout}
              className="bg-gray-600 text-white rounded-lg py-2 hover:bg-gray-700 transition w-full"
            >
              Logout
            </button>
            <button
              onClick={handleDeleteAccount}
              className="bg-red-600 text-white rounded-lg py-2 hover:bg-red-700 transition w-full"
            >
              Delete Account
            </button>
          </div>
        </Card>
      </div>
    );
  }

  // ===================== main dashboard layout =====================

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-3 sm:p-4 w-full max-w-screen-sm sm:max-w-2xl mx-auto">
      <h2 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-center">
        Member Dashboard
      </h2>

      {/* Tabs row (like chief but only 3 tabs: home/troops/reinforcements) */}
      <div className="w-full overflow-x-auto mb-4 sm:mb-6">
        <div className="flex gap-2 sm:gap-3 whitespace-nowrap">
          {[
            ["home", "Home"],
            ["troops", "Troops"],
            ["reinforcements", "Reinforcements"],
            ["tips", "Tips"],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 rounded-lg text-sm sm:text-base ${
                activeTab === id
                  ? "bg-blue-600 text-white"
                  : "bg-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ---------------- HOME TAB ---------------- */}
      {activeTab === "home" && (
        <div className="w-full space-y-6">
          {/* Alliance Overview */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3 sm:mb-4">
              Alliance Overview
            </h3>
            <p className="text-sm sm:text-base text-gray-800">
              Alliance Name: {alliance?.allianceName || "N/A"}
            </p>
            <p className="text-sm sm:text-base text-gray-800">
              Event Date (Local): {formatDate(eventDate)}
            </p>
            <p className="text-sm sm:text-base text-gray-800">
              Event Date (UTC): {formatDate(eventDate, true)}
            </p>
          </Card>

          {/* Personal Info */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3 sm:mb-4">
              Personal Info
            </h3>

            <p className="text-sm sm:text-base text-gray-800">
              In-Game Name: {ingameName}
            </p>
            <p className="text-sm sm:text-base text-gray-800">
              Coordinates: ({x}, {y})
            </p>

            <div className="flex items-center gap-2 mb-3">
              <input
                type="checkbox"
                checked={eventParticipation}
                onChange={(e) =>
                  handleParticipationToggle(e.target.checked)
                }
                className="h-5 w-5"
              />
              <label className="text-sm font-medium">
                Participate in next event
              </label>
            </div>

            {/* Save coords */}
            <form
              onSubmit={handleSaveCoordinates}
              className="flex flex-col gap-2 sm:gap-3 mt-2"
            >
              <input
                type="number"
                inputMode="numeric"
                placeholder="X Coordinate"
                value={x}
                onChange={(e) => setX(e.target.value)}
                className="border p-2 rounded-lg"
              />

              <input
                type="number"
                inputMode="numeric"
                placeholder="Y Coordinate"
                value={y}
                onChange={(e) => setY(e.target.value)}
                className="border p-2 rounded-lg"
              />

              <button
                type="submit"
                className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
              >
                Save Coordinates
              </button>
            </form>

            {/* Profile + Logout buttons */}
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => setShowEditProfile((v) => !v)}
                className="bg-blue-600 text-white rounded-lg py-2 px-3 hover:bg-blue-700 transition"
              >
                {showEditProfile ? "Cancel" : "Edit Profile"}
              </button>

              <button
                onClick={handleLogout}
                className="bg-red-600 text-white rounded-lg py-2 px-3 hover:bg-red-700 transition"
              >
                Logout
              </button>
            </div>

            {/* Inline Edit Profile form (mirrors chief: autofocus name field) */}
            {showEditProfile && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleUpdateProfile({
                    name: newName,
                    currentPassword,
                    newPassword,
                  });
                }}
                className="flex flex-col gap-2 sm:gap-3 mt-4"
              >
                <div>
                  <label className="block text-sm font-medium">
                    New Name
                  </label>
                  <input
                    ref={newNameRef}
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="border p-2 rounded-lg w-full"
                    placeholder="Enter new name"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    Current Password (required for password change)
                  </label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) =>
                      setCurrentPassword(e.target.value)
                    }
                    className="border p-2 rounded-lg w-full"
                    placeholder="Enter current password"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    New Password (optional)
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="border p-2 rounded-lg w-full"
                    placeholder="Enter new password"
                  />
                </div>

                <button
                  type="submit"
                  className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
                >
                  Save Profile
                </button>
              </form>
            )}
          </Card>
        </div>
      )}

      {/* ---------------- TROOPS TAB ---------------- */}
      {activeTab === "troops" && (
        <TroopsTab
          initialTroopsData={troopsData}
          initialMarches={marches}
          initialReinforcementCapacity={reinforcementCapacity}
          initialMarchCapacity={marchCapacity}
          initialRallyCapacity={rallyCapacity}
          setMessage={setMessage}
          calculateTotalTroops={calculateTotalTroops}
          calculateTroopPower={calculateTroopPower}
          calculateTroopsByType={calculateTroopsByType}
          toRomanNumeral={toRomanNumeral}
          onSaveTroops={saveTroopsToDB}
          onSaveUserData={saveUserCapsToDB}
        />
      )}

      {/* ---------------- REINFORCEMENTS TAB ---------------- */}
      {activeTab === "reinforcements" && (
        <div className="w-full">
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              🛡️ Personal Reinforcements Summary
            </h3>

            {/* Troops YOU must send */}
            <h4 className="text-base sm:text-lg font-medium mb-2 text-green-700">
              ➤ Troops You Must Send
            </h4>
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              These are the players you need to reinforce. Make sure
              you <strong>send exactly the listed amount</strong>.
            </p>

            {/* Equalize hint when ALL of the player's marches are evenly split (±10 troop margin) */}
            {usedAllMarches && areAllWithin10 && (
              <div className="bg-yellow-50 border-l-4 border-yellow-500 p-3 sm:p-4 rounded shadow-sm mb-6 mt-2">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 text-2xl">💡</div>
                  <div className="flex-1 min-w-0">
                    <h5 className="text-sm sm:text-base font-semibold text-yellow-800 mb-1">
                      Tip: Use the Equalize button
                    </h5>
                    <p className="text-xs sm:text-sm text-yellow-700 mb-1">
                      All <strong>{used}</strong> of your marches are around{" "}
                      <strong>{perMarch.toLocaleString()}</strong> troops each.
                    </p>
                    <p className="text-xs sm:text-sm text-yellow-700">
                      In the game's deploy screen, tap{" "}
                      <strong className="text-yellow-900">Equalize</strong> to autosplit{" "}
                      <strong>{total.toLocaleString()}</strong> troops equally across your
                      marches.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Hero buff reminder - ADD THIS BLOCK */}
            {!hideHeroBuffNotice && (
              <div className="bg-indigo-50 border-l-4 border-indigo-500 p-3 sm:p-4 rounded shadow-sm mb-4">
                <div className="flex items-start gap-3">
                  <div className="text-2xl" aria-hidden="true">🛡️</div>
                  <div className="flex-1">
                    <h5 className="text-sm sm:text-base font-semibold text-indigo-800 mb-1">
                      Keep your strongest heroes in your castle
                    </h5>
                    <p className="text-xs sm:text-sm text-indigo-700">
                      Hero buffs only apply when heroes are inside your own castle, not in castles you reinforce!
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHideHeroBuffNotice(true)}
                    className="ml-2 text-xs sm:text-sm text-indigo-700 hover:underline flex-shrink-0"
                    aria-label="Dismiss hero reminder"
                  >
                    Got it
                  </button>
                </div>
              </div>
            )}


            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 mb-4">
                <thead>
                  <tr>
                    <th className="p-2">Receiver</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reinforcementAssignments &&
                    reinforcementAssignments.assignments
                      ?.filter(
                        (a) => a.senderId === auth.currentUser.uid
                      )
                      .map((assignment, index) => (
                        <tr
                          key={index}
                          className="border-t"
                        >
                          <td className="p-2 font-semibold">
                            {assignment.receiverName}
                          </td>
                          <td
                            className="p-2 cursor-pointer text-green-700 hover:underline"
                            onClick={() => {
                              if (usedAllMarches && areAllWithin10) {
                                setWarningAssignment(assignment);
                                setShowEqualizeWarning(true);
                              } else {
                                setSelectedAssignment(assignment);
                              }
                            }}
                            
                          >
                            Send{" "}
                            <strong>
                              {assignment.troopsSent}
                            </strong>{" "}
                            troops to{" "}
                            <strong>
                              {assignment.receiverName}
                            </strong>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>

            {/* Troops YOU will receive */}
            <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">
              ➤ Troops You Will Receive
            </h4>
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              The following players will send reinforcements to you.{" "}
              <strong>
                Do not send troops to them
              </strong>
              .
            </p>

            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                <thead>
                  <tr>
                    <th className="p-2">Sender</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reinforcementAssignments &&
                    reinforcementAssignments.assignments
                      ?.filter(
                        (a) => a.receiverId === auth.currentUser.uid
                      )
                      .map((assignment, index) => (
                        <tr
                          key={index}
                          className="border-t"
                        >
                          <td className="p-2 font-semibold">
                            {assignment.senderName}
                          </td>
                          <td
                            className="p-2 cursor-pointer text-blue-600 hover:underline"
                            onClick={() =>
                              setSelectedAssignment(assignment)
                            }
                          >
                            You will receive{" "}
                            <strong>
                              {assignment.troopsSent}
                            </strong>{" "}
                            troops from{" "}
                            <strong>
                              {assignment.senderName}
                            </strong>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* Tips Tab */}
      {activeTab === "tips" && (
        <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-md">
          <h3 className="text-xl sm:text-2xl font-bold mb-4 flex items-center gap-2">
            💡 Viking Vengeance Tips
          </h3>

          {/* Wave Pattern Reference */}
          <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded mb-6">
            <h4 className="font-semibold text-blue-900 mb-2">📊 Wave Targets</h4>
            <ul className="list-disc ml-5 text-sm text-blue-800">
              <li><strong>Waves 1-6, 8-9, 11-13, 15-16, 18-19:</strong> All Members</li>
              <li><strong>Waves 7, 14, 17:</strong> Online Members Only</li>
              <li><strong>Waves 10, 20:</strong> HQ Only</li>
            </ul>
          </div>

          {/* Key Strategies */}
          <div className="space-y-4">
            <div className="bg-green-50 border-l-4 border-green-500 p-4 rounded">
              <h5 className="font-semibold text-green-900 mb-2">🎯 Maximize Points</h5>
              <ul className="list-disc ml-5 text-sm text-green-800 space-y-1">
              <li><strong>Follow the reinforcement plan</strong> – Empty your city by sending ALL troops to the exact members listed in the Reinforcements tab: make sure to send the exact number and type of troops to each member!</li>
                <li><strong>Reinforcing creates bonus points</strong> for you without stealing from the host.</li>
                <li><strong>Don't heal wounded troops</strong> during the event – healed troops return to your city immediately and will fight incoming waves, stealing kills (and points) from allies reinforcing you. Wait until the event ends to heal.</li>
              </ul>
            </div>

            <div className="bg-purple-50 border-l-4 border-purple-500 p-4 rounded">
              <h5 className="font-semibold text-purple-900 mb-2">🛡️ Heroes</h5>
              <ul className="list-disc ml-5 text-sm text-purple-800 space-y-1">
                <li><strong>Keep at home:</strong> Your top 3 defense heroes (e.g., Jabel, Howard, Quinn for F2P)</li>
                <li><strong>Send as reinforcements:</strong> Bear Hunt joiner heroes (Chenko, Amadeus, Yeonwoo, Amane) in the first slot for maximum kills</li>
              </ul>
            </div>

            <div className="bg-orange-50 border-l-4 border-orange-500 p-4 rounded">
              <h5 className="font-semibold text-orange-900 mb-2">⚡ HQ Waves (10 & 20)</h5>
              <ul className="list-disc ml-5 text-sm text-orange-800 space-y-1">
                <li><strong>After wave 9/19 ends:</strong> Recall ONE strong march and send it to HQ</li>
                <li><strong>After wave 10 ends:</strong> Send that march back to reinforce allies</li>
                <li><strong>Timing is key:</strong> Wait until wave 9/19 fully completes before recalling</li>
              </ul>
            </div>

            <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded">
              <h5 className="font-semibold text-red-900 mb-2">❌ What NOT to Do</h5>
              <ul className="list-disc ml-5 text-sm text-red-800 space-y-1">
                <li><strong>Don't heal troops</strong> during the event (they'll return home and steal kills)</li>
                <li><strong>Don't leave troops home (especially Infantry/Cavalry)</strong> (they steal reinforcement points from allies)</li>
                <li><strong>Prioritize reinforcing online members</strong> – Waves 7, 14, and 17 only target online players, so reinforcing offline members during these waves earns zero points. Additionally, offline players typically have troops stationed at home that steal kills from your reinforcements even during regular waves.</li>
              </ul>
            </div>

            <div className="bg-gray-50 border-l-4 border-gray-500 p-4 rounded">
              <h5 className="font-semibold text-gray-900 mb-2">📝 Quick Checklist</h5>
              <ul className="list-disc ml-5 text-sm text-gray-800 space-y-1">
                <li>✅ Be online during the event</li>
                <li>✅ Empty your base by sending reinforcements according to the plan in the Reinforcements tab</li>
                <li>✅ Keep 3 strong defense heroes at home</li>
                <li>✅ Use Bear Hunt joiner heroes when reinforcing</li>
                <li>✅ Prioritize reinforcing online members</li>
                <li>✅ Send march to HQ for waves 10 & 20</li>
              </ul>
            </div>
          </div>
        </div>
      )}


      {/* ------- Modals ------- */}

      {showEqualizeWarning && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowEqualizeWarning(false)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base sm:text-lg font-semibold mb-4 text-orange-700">
              ⚠️ Use Equalize Button
            </h3>
            
            <p className="text-sm text-gray-700 mb-4">
              Your marches are equally split, so you should use the{" "}
              <strong>Equalize</strong> button in the game instead of manually entering troop amounts.
            </p>

            <div className="rounded border bg-gray-50 p-3 mb-4">
              <img
                src={"/help/equalize.jpg"}
                alt="Equalize button location"
                className="w-full h-auto rounded"
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setShowEqualizeWarning(false);
                  setWarningAssignment(null);
                }}
                className="flex-1 bg-gray-400 text-white rounded-lg py-2 hover:bg-gray-500"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setShowEqualizeWarning(false);
                  setSelectedAssignment(warningAssignment);
                  setWarningAssignment(null);
                }}
                className="flex-1 bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700"
              >
                View Troops Anyway
              </button>
            </div>

          </div>
        </div>
      )}


      {/* assignment details modal */}
      {selectedAssignment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedAssignment(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base sm:text-xl font-semibold mb-3 leading-snug break-words text-center">
              <span className="block text-blue-700">
                {selectedAssignment.senderName} → {selectedAssignment.receiverName}
              </span>
              <span className="block text-xs sm:text-base text-gray-700 mt-1">
                Troops Sent: <strong>{selectedAssignment.troopsSent.toLocaleString()}</strong> &nbsp;|&nbsp; Power:{" "}
                <strong>{selectedAssignment.powerSent.toFixed(2)}</strong>
              </span>
            </h3>

            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 mb-3">
                <thead>
                  <tr>
                    <th className="p-2">Tier</th>
                    <th className="p-2">Infantry</th>
                    <th className="p-2">Cavalry</th>
                    <th className="p-2">Archer</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((tier) => (
                    <tr key={tier} className="border-t">
                      <td className="p-2">{toRomanNumeral(tier)}</td>
                      <td className="p-2">{selectedAssignment.troopsSentByType.infantry[tier] || 0}</td>
                      <td className="p-2">{selectedAssignment.troopsSentByType.cavalry[tier] || 0}</td>
                      <td className="p-2">{selectedAssignment.troopsSentByType.archer[tier] || 0}</td>
                    </tr>
                  ))}
                  <tr className="border-t font-semibold">
                    <td className="p-2">Total</td>
                    <td className="p-2">
                      {Object.values(selectedAssignment.troopsSentByType.infantry).reduce((sum, c) => sum + c, 0)}
                    </td>
                    <td className="p-2">
                      {Object.values(selectedAssignment.troopsSentByType.cavalry).reduce((sum, c) => sum + c, 0)}
                    </td>
                    <td className="p-2">
                      {Object.values(selectedAssignment.troopsSentByType.archer).reduce((sum, c) => sum + c, 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </TableWrap>
            
            <button 
              onClick={() => setSelectedAssignment(null)} 
              className="bg-red-600 text-white rounded-lg py-2 w-full hover:bg-red-700"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {message && (
        <p className="text-center mt-2 text-sm sm:text-base">
          {message}
        </p>
      )}
    </div>
  );
}
