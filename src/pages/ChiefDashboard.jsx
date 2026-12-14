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
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";
import { useNavigate } from "react-router-dom";
import HelpButton from "../components/HelpButton";
import {
  signOut,
  onAuthStateChanged,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "firebase/auth";


const EditProfileForm = memo(function EditProfileForm({ currentName, onSubmit }) {
  const [name, setName] = useState(currentName || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const nameRef = useRef(null);

  useEffect(() => {
    setName(currentName || "");
    // 👇 Focus name box after a tiny delay to ensure it's mounted
    const timer = setTimeout(() => {
      if (nameRef.current) nameRef.current.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [currentName]);
  

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ name, currentPassword, newPassword });
      }}
      className="flex flex-col gap-2 sm:gap-3 mt-4"
    >
      <div>
        <label className="block text-sm font-medium">New Name</label>
        <input
          ref={nameRef}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => {
            requestAnimationFrame(() => {
              const el = nameRef.current;
              if (el) {
                const len = el.value.length;
                el.setSelectionRange(len, len);
              }
            });
          }}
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
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="border p-2 rounded-lg w-full"
          placeholder="Enter current password"
        />
      </div>
      <div>
        <label className="block text-sm font-medium">New Password (optional)</label>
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
  );
});

// Troop power values
const TROOP_POWER = {
  infantry: { 1: 12, 2: 16, 3: 24, 4: 36, 5: 52, 6: 80, 7: 112, 8: 152, 9: 200, 10: 260 },
  archer: { 1: 10, 2: 14, 3: 22, 4: 35, 5: 50, 6: 78, 7: 109, 8: 148, 9: 195, 10: 253 },
  cavalry: { 1: 11, 2: 15, 3: 23, 4: 35, 5: 51, 6: 79, 7: 111, 8: 151, 9: 197, 10: 255 },
};

// Helper function to convert number to Roman numeral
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

// Helper function to format ISO date to "DD Mon. YYYY HH:MM"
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
    const timeZone = date.toLocaleString("en-US", { timeZoneName: "short" }).split(" ").pop();
    return `${day} ${month}. ${year} ${hours}:${minutes} ${timeZone}`;
  } catch (error) {
    console.error("Error formatting date:", error);
    return "Invalid date";
  }
};

// Helper function to get current UTC date for min attribute
const getMinDateTime = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

// Helper function to parse troops string to object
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
  if (troopsStr && typeof troopsStr === "string") {
    const entries = troopsStr.split(",").filter((entry) => entry.trim() !== "");
    entries.forEach((entry) => {
      const [type, tierStr, countStr] = entry.split(":");
      const tier = parseInt(tierStr);
      const count = parseInt(countStr);
      if (["infantry", "cavalry", "archer"].includes(type) && tier >= 1 && tier <= 10 && !isNaN(count) && count >= 0) {
        troops[type][tier] = count;
      }
    });
  }
  return troops;
};

// Helper function to calculate total troops
const calculateTotalTroops = (troopsData) => {
  try {
    let total = 0;
    ["infantry", "cavalry", "archer"].forEach((type) => {
      Object.values(troopsData[type]).forEach((count) => {
        total += Number(count) || 0;
      });
    });
    return total;
  } catch (error) {
    console.error("Error calculating total troops:", error);
    return 0;
  }
};

// Helper function to calculate total troops by type
const calculateTroopsByType = (troopsData) => {
  try {
    const totals = { infantry: 0, cavalry: 0, archer: 0 };
    ["infantry", "cavalry", "archer"].forEach((type) => {
      totals[type] = Object.values(troopsData[type]).reduce((sum, count) => sum + (Number(count) || 0), 0);
    });
    return totals;
  } catch (error) {
    console.error("Error calculating troops by type:", error);
    return { infantry: 0, cavalry: 0, archer: 0 };
  }
};

// Helper function to calculate troop power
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
  } catch (error) {
    console.error("Error calculating troop power:", error);
    return 0;
  }
};

// Helper function to aggregate total received troops
const aggregateReceivedTroops = (assignments) => {
  const totalTroops = {
    infantry: {},
    cavalry: {},
    archer: {},
  };
  for (let tier = 1; tier <= 10; tier++) {
    totalTroops.infantry[tier] = 0;
    totalTroops.cavalry[tier] = 0;
    totalTroops.archer[tier] = 0;
  }
  assignments.forEach((assignment) => {
    ["infantry", "cavalry", "archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        totalTroops[type][tier] += assignment.troopsSentByType[type][tier] || 0;
      }
    });
  });
  return totalTroops;
};

const getEvenlySpitMarches = () => {
  if (!reinforcementAssignments || !reinforcementAssignments.evenlySpitMarches) {
    return [];
  }
  
  // Filter for current player's sends only
  return reinforcementAssignments.evenlySpitMarches.filter(
    m => m.senderId === auth.currentUser.uid
  );
};

// child component for Troops tab
const TroopsTab = memo(function TroopsTab({
  initialTroopsData,
  initialMarches,
  initialReinforcementCapacity,
  initialMarchCapacity,
  initialRallyCapacity,
  setHelpPopup,
  setMessage,
  onSaveTroops,
  onSaveUserData,
  calculateTotalTroops,
  calculateTroopPower,
  calculateTroopsByType,
  toRomanNumeral,
}) {
  // local, editable copies so parent doesn’t re-render every keystroke
  const [editTroops, setEditTroops] = useState(initialTroopsData);
  const [editMarches, setEditMarches] = useState(initialMarches);
  const [editReinfCap, setEditReinfCap] = useState(initialReinforcementCapacity);
  const [editMarchCap, setEditMarchCap] = useState(initialMarchCapacity);
  const [editRallyCap, setEditRallyCap] = useState(initialRallyCapacity);

  // keep fields in sync if parent props change (e.g. after load)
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

  // Stable refs so browser keeps focus
  const inputRefs = useRef({}); // {`${type}-${tier}`: ref}
  const marchesRef = useRef(null);
  const reinfCapRef = useRef(null);
  const marchCapRef = useRef(null);
  const rallyCapRef = useRef(null);

  const handleCellChange = (type, tier, rawVal) => {
    const parsed = parseInt(rawVal, 10);
    setEditTroops((prev) => ({
      ...prev,
      [type]: {
        ...prev[type],
        [tier]: isNaN(parsed) || parsed < 0 ? 0 : parsed,
      },
    }));
  };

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
    await onSaveTroops(editTroops); // parent does Firestore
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
      {/* Troops grid card */}
      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form onSubmit={handleSubmitTroops}>
          <h3 className="text-lg sm:text-xl font-semibold mb-3 flex items-center">
            Manage Troops (Total: {calculateTotalTroops(editTroops)} troops, Power:{" "}
            {calculateTroopPower(editTroops)})
            <HelpButton
              title="How to view your troops in-game"
              steps={[
                { img: "/help/step1_profile.jpg", caption: "Tap your profile picture (top left corner)." },
                { img: "/help/step2_squad.jpg", caption: "Tap the Squad button to open troop menu." },
                { img: "/help/step3_troops.jpg", caption: "Here you can view your troops by tier and type." }
              ]}
            />
          </h3>

          {/* table wrapper */}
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
                                // If it's exactly "0", clear it for easier typing
                                if (e.target.value === "0") {
                                  // set to "" visually, but don't update state yet.
                                  // We just temporarily clear the DOM value.
                                  e.target.value = "";
                                }

                                // Put caret at end just in case mobile selects weirdly
                                requestAnimationFrame(() => {
                                  try {
                                    const el = inputRefs.current[refKey]?.current;
                                    if (el) {
                                      const len = el.value.length;
                                      el.setSelectionRange(len, len);
                                    }
                                  } catch {}
                                });
                              }}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();

                                // If user left it blank or typed something invalid/negative,
                                // force it to 0 in BOTH DOM and state.
                                if (raw === "" || isNaN(parseInt(raw, 10)) || parseInt(raw, 10) < 0) {
                                  // update local troops state to 0
                                  setEditTroops((prev) => ({
                                    ...prev,
                                    [type]: {
                                      ...prev[type],
                                      [tier]: 0,
                                    },
                                  }));
                                  // also reflect 0 in the DOM so it's not empty on next focus loss
                                  e.target.value = "0";
                                }
                              }}
                              onChange={(e) => {
                                // read what user typed (includes "")
                                const rawVal = e.target.value;

                                // Remember caret before we mess with focus
                                const cursorPos = e.target.selectionStart;

                                // Update local state with parsed int or 0 fallback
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

                                // After React state update, re-focus the same input + restore caret
                                requestAnimationFrame(() => {
                                  const el = inputRefs.current[refKey]?.current;
                                  if (el && document.activeElement !== el) {
                                    el.focus({ preventScroll: true });
                                  }
                                  if (el && cursorPos != null) {
                                    try {
                                      // If user deleted to "", keep caret at position 0 instead of throwing
                                      const pos =
                                        rawVal === "" || rawVal === "0"
                                          ? Math.min(cursorPos, (el.value || "").length)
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
                    <td className="p-2">{calculateTroopsByType(editTroops).infantry}</td>
                    <td className="p-2">{calculateTroopsByType(editTroops).cavalry}</td>
                    <td className="p-2">{calculateTroopsByType(editTroops).archer}</td>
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

      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form onSubmit={handleSubmitUserData} className="flex flex-col gap-3">
          <h3 className="text-lg sm:text-xl font-semibold">Update Marches and Capacities</h3>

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
                if (raw === "" || isNaN(parseInt(raw, 10)) || parseInt(raw, 10) < 0) {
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
                  if (el && document.activeElement !== el) el.focus({ preventScroll: true });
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
                    caption: "Tap your Embassy building, then tap the 'Reinforcements' button to open the reinforcement screen.",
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
                if (raw === "" || isNaN(parseInt(raw, 10)) || parseInt(raw, 10) < 0) {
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
                  if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                  if (el && pos != null) el.setSelectionRange(pos, pos);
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
                    caption: "Tap on a nearby Terror (or Beast) and press the 'Rally' button to start setting up a rally.",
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
                if (raw === "" || isNaN(parseInt(raw, 10)) || parseInt(raw, 10) < 0) {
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
                  if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                  if (el && pos != null) el.setSelectionRange(pos, pos);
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


export default function ChiefDashboard() {
  const [keyCount, setKeyCount] = useState(1);
  const [role, setRole] = useState("member");
  const [keys, setKeys] = useState([]);
  const [message, setMessage] = useState("");
  const [alliance, setAlliance] = useState(null);
  const [membersCount, setMembersCount] = useState(1);
  const [marches, setMarches] = useState(0);
  const [reinforcementCapacity, setReinforcementCapacity] = useState(0);
  const [marchCapacity, setMarchCapacity] = useState(0);
  const [troopsData, setTroopsData] = useState({
    infantry: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    archer: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
    cavalry: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 },
  });
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [ingameName, setIngameName] = useState("");
  const [newName, setNewName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [eventDate, setEventDate] = useState("");
  const [eventParticipation, setEventParticipation] = useState(false);
  const [members, setMembers] = useState([]);
  const [selectedMemberTroops, setSelectedMemberTroops] = useState(null);
  const [selectedMember, setSelectedMember] = useState(null);
  const [activeTab, setActiveTab] = useState("home");
  const [reinforcementAssignments, setReinforcementAssignments] = useState({
    assignments: [],
    unassigned: [],
    evenlySpitMarches: [], // ADD THIS
  });
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedReceivedTroops, setSelectedReceivedTroops] = useState(null);
  const [selectedReceivedPower, setSelectedReceivedPower] = useState(null);
  const [selectedCastleTroops, setSelectedCastleTroops] = useState(null);
  const [selectedTroopPopup, setSelectedTroopPopup] = useState(null);
  const [helpPopup, setHelpPopup] = useState(null);
  const [rallyCapacity, setRallyCapacity] = useState(0);
  const xRef = useRef(null);
  const yRef = useRef(null);
  const keyCountRef = useRef(null);
  const [confirmResetModal, setConfirmResetModal] = useState(false);
  const [onConfirmReset, setOnConfirmReset] = useState(null);
  const [allianceId, setAllianceId] = useState(null);

  // 🐻 NEW: Bear hunt states
  const [bearParticipation, setBearParticipation] = useState(false);
  const [bearTrapX, setBearTrapX] = useState(0);
  const [bearTrapY, setBearTrapY] = useState(0);
  const bearTrapXRef = useRef(null); // for focus behavior like X/Y coords
  const bearTrapYRef = useRef(null);
  const [bearPlan, setBearPlan] = useState(null);

  // 🐻 NEW: full rally simulation result with assignments
  const [bearSimulation, setBearSimulation] = useState(null);
  const [isBearSimulating, setIsBearSimulating] = useState(false);

  // Equalize modal state
  const [showEqualizeHelp, setShowEqualizeHelp] = useState(false);
  const [showEqualizeWarning, setShowEqualizeWarning] = useState(false);
  const [warningAssignment, setWarningAssignment] = useState(null);
  const [pendingReceivedTroops, setPendingReceivedTroops] = useState(null);

  // Hero-buff reminder
  const [hideHeroBuffNotice, setHideHeroBuffNotice] = useState(false);

  // Reset hero notice when switching to Reinforcements tab
  useEffect(() => {
    if (activeTab === 'reinforcements') {
      setHideHeroBuffNotice(false);
    }
  }, [activeTab]);



  // Computed flags for strict "all marches evenly split"
  const { usedAllMarches, areAllWithin10, perMarch, total, used } = useMemo(() => {
    const assigns = reinforcementAssignments?.assignments || [];
    const mySends = assigns.filter(a => a.senderId === auth.currentUser.uid);

    const meProfile = (members || []).find(m => m.userId === auth.currentUser.uid);
    const plannedMarches = Number(meProfile?.marches) || 0;

    const usedAll = plannedMarches > 0 && mySends.length === plannedMarches;

    let within10 = false;
    let commonPerMarch = 0;
    let totalTroops = 0;
    const usedCount = mySends.length;

    if (usedAll && usedCount >= 2) {
      const amounts = mySends.map(m => Number(m.troopsSent) || 0);
      within10 = amounts.every((amt, i) =>
        amounts.every((other, j) => i === j || Math.abs(amt - other) <= 10)
      );

      totalTroops = amounts.reduce((s, x) => s + x, 0);

      const freq = {};
      amounts.forEach(x => { freq[x] = (freq[x] || 0) + 1; });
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
  }, [reinforcementAssignments?.assignments, members, auth.currentUser?.uid]);



  const navigate = useNavigate();

  useEffect(() => {
    if (showEditProfile) {
      setNewName(ingameName || "");
      setCurrentPassword("");
      setNewPassword("");
    }
  }, [showEditProfile, ingameName]);

  // Fetch user and alliance data
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setMessage("❌ Please log in");
        setLoading(false);
        navigate("/login");
        return;
      }

      try {
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists() || userSnap.data().role !== "chief") {
          setMessage("❌ Unauthorized: Not a chief");
          setLoading(false);
          navigate("/login");
          return;
        }

        const userData = userSnap.data();
        const allianceIdFromUser = userSnap.data().allianceId || user.uid;
        setAllianceId(allianceIdFromUser);
        setMarches(userData.marches || 0);
        setReinforcementCapacity(userData.reinforcementCapacity || 0);
        setMarchCapacity(userData.marchCapacity || 0);
        setRallyCapacity(userData.rallyCapacity || 0);
        setIngameName(userData.ingameName || "");
        setX(userData.x || 0);
        setY(userData.y || 0);
        setEventParticipation(userData.eventParticipation || false);
        setTroopsData(parseTroops(userData.troopsData));

        setBearParticipation(userData.bearParticipation || false);

        const allianceId = userSnap.data().allianceId || user.uid;
        const allianceRef = doc(db, "alliances", allianceIdFromUser);
        const allianceSnap = await getDoc(allianceRef);
        if (allianceSnap.exists()) {
          setAlliance(allianceSnap.data());
          setEventDate(allianceSnap.data().eventDate || "");
          setBearTrapX(allianceSnap.data().bearTrapX || 0);
          setBearTrapY(allianceSnap.data().bearTrapY || 0);
        } else {
          setMessage("❌ No alliance found");
          setLoading(false);
          navigate("/register");
          return;
        }

        // Fetch member keys and members data
        const keysQuery = query(collection(db, "memberKeys"), where("allianceId", "==", user.uid));
        const keysSnap = await getDocs(keysQuery);
        const keysData = await Promise.all(
          keysSnap.docs.map(async (docItem) => {
            const keyData = docItem.data();
            let ingameName = "N/A";
            if (keyData.usedBy) {
              const userRef = doc(db, "users", keyData.usedBy);
              const userSnap = await getDoc(userRef);
              if (userSnap.exists()) {
                ingameName = userSnap.data().ingameName || "N/A";
              }
            }
            return { id: docItem.id, ...keyData, ingameName };
          })
        );
        setKeys(keysData);

        const usedKeysQuery = query(
          collection(db, "memberKeys"),
          where("allianceId", "==", user.uid),
          where("used", "==", true)
        );
        const usedKeysSnap = await getDocs(usedKeysQuery);
        setMembersCount(usedKeysSnap.size + 1);

        // Fetch all members (including chief) with full data
        const membersData = [];
        const chiefRef = doc(db, "users", user.uid);
        const chiefSnap = await getDoc(chiefRef);
        if (chiefSnap.exists()) {
          const chiefData = chiefSnap.data();
          membersData.push({
            userId: user.uid,
            ingameName: chiefData.ingameName || "N/A",
            role: "chief",
            x: chiefData.x || 0,
            y: chiefData.y || 0,
            eventParticipation: chiefData.eventParticipation || false,
            bearParticipation: chiefData.bearParticipation || false, // 🐻 NEW
            troopsData: chiefData.troopsData || "",
            marches: chiefData.marches || 0,
            marchCapacity: chiefData.marchCapacity || 0,
            reinforcementCapacity: chiefData.reinforcementCapacity || 0,
            rallyCapacity: chiefData.rallyCapacity || 0,
          });
        }
        for (const keyDoc of keysSnap.docs) {
          const keyData = keyDoc.data();
          if (keyData.usedBy) {
            const userRef = doc(db, "users", keyData.usedBy);
            const userSnap = await getDoc(userRef);
            if (userSnap.exists()) {
              const userData = userSnap.data();
              membersData.push({
                userId: keyData.usedBy,
                ingameName: userData.ingameName || "N/A",
                role: keyData.role,
                x: userData.x || 0,
                y: userData.y || 0,
                eventParticipation: userData.eventParticipation || false,
                troopsData: userData.troopsData || "",
                marches: userData.marches || 0,
                marchCapacity: userData.marchCapacity || 0,
                reinforcementCapacity: userData.reinforcementCapacity || 0,
                rallyCapacity: userData.rallyCapacity || 0,
              });
            }
          }
        }
        setMembers(membersData);

        // Fetch reinforcement assignments
        const assignmentsRef = doc(db, `alliances/${allianceId}/reinforcementAssignments`, "current");
        const assignmentsSnap = await getDoc(assignmentsRef);
        if (assignmentsSnap.exists) {
          setReinforcementAssignments({
            assignments: assignmentsSnap.data().assignments || [],
            unassigned: assignmentsSnap.data().finalUnassigned || [],
            evenlySpitMarches: assignmentsSnap.data().evenlySpitMarches || [],  // ADD THIS LINE
          });
        }


        setLoading(false);
      } catch (error) {
        console.error("Error fetching user or alliance:", error);
        setMessage("Error: " + error.message);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [navigate]);

  // Handle generating keys
  const handleGenerateKeys = async () => {
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    if (!allianceId) {
      setMessage("❌ Alliance ID not found. Please refresh or re-login.");
      return;
    }
    try {
      const batch = writeBatch(db);
      const newKeys = [];
      for (let i = 0; i < keyCount; i++) {
        const newKey = uuidv4().slice(0, 8);
        const keyRef = doc(db, "memberKeys", newKey);
        batch.set(keyRef, {
          key: newKey,
          role,
          allianceId: allianceId,
          used: false,
          createdAt: new Date(),
        });
        newKeys.push(newKey);
      }
      await batch.commit();
      setMessage(`✅ ${keyCount} keys generated: ${newKeys.join(", ")}`);
      const keysQuery = query(collection(db, "memberKeys"), where("allianceId", "==", allianceId));
      const keysSnap = await getDocs(keysQuery);
      const keysData = await Promise.all(
        keysSnap.docs.map(async (docItem) => {
          const keyData = docItem.data();
          let ingameName = "N/A";
          if (keyData.usedBy) {
            const userRef = doc(db, "users", keyData.usedBy);
            const userSnap = await getDoc(userRef);
            if (userSnap.exists()) {
              ingameName = userSnap.data().ingameName || "N/A";
            }
          }
          return { id: docItem.id, ...keyData, ingameName };
        })
      );
      setKeys(keysData);
    } catch (error) {
      console.error("Error generating keys:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Handle deleting key
  const handleDeleteKey = async (keyId) => {
    try {
      await deleteDoc(doc(db, "memberKeys", keyId));
      setKeys(keys.filter((k) => k.id !== keyId));
      setMessage("✅ Key deleted");
    } catch (error) {
      console.error("Error deleting key:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Chief-only: promote/demote member
  const handleChangeMemberRole = async (userId, newRole, keyId) => {
    try {
      const batch = writeBatch(db);

      // 1) Update user role (allowed by your /users rules for leader/chief in same alliance)
      const userRef = doc(db, "users", userId);
      batch.update(userRef, { role: newRole });

      // 2) Update key role (now allowed by the new memberKeys rule above)
      const keyRef = doc(db, "memberKeys", keyId);
      batch.update(keyRef, { role: newRole });

      await batch.commit();

      // Optimistic UI
      setKeys(prev => prev.map(k => (k.id === keyId ? { ...k, role: newRole } : k)));
      setMembers(prev => prev.map(m => (m.userId === userId ? { ...m, role: newRole } : m)));

      setMessage(`✅ ${newRole === "leader" ? "Promoted to leader" : "Set to member"}.`);
    } catch (error) {
      console.error("Error changing role:", error);
      setMessage("Error: " + error.message);
    }
  };



  // Handle updating coordinates
  const handleSaveCoordinates = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        x: parseInt(x),
        y: parseInt(y),
        updatedAt: new Date(),
      });
      setMessage("✅ Coordinates saved");
    } catch (error) {
      console.error("Error saving coordinates:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Handle updating profile
  const handleUpdateProfile = async (e) => {
    e.preventDefault();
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
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
      }
      if (newName) {
        const userRef = doc(db, "users", user.uid);
        await updateDoc(userRef, { ingameName: newName });
        setIngameName(newName);
      }
      setShowEditProfile(false);
      setMessage("✅ Profile updated");
    } catch (error) {
      console.error("Profile update error:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Handle logout
  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout error:", error);
      setMessage("Error: " + error.message);
      return;
    }
    setMessage("✅ Logged out successfully");
    navigate("/login");
  };

  // Handle saving troops
  const handleSaveTroops = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    const troopsStr = [];
    ["infantry", "cavalry", "archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        const count = troopsData[type][tier];
        if (count > 0) {
          troopsStr.push(`${type}:${tier}:${count}`);
        }
      }
    });
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        troopsData: troopsStr.join(","),
        updatedAt: new Date(),
      });
      setMessage("✅ Troops saved successfully!");
    } catch (error) {
      console.error("Error saving troops:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Handle troop change
  const handleTroopChange = (type, tier, value) => {
    const count = Math.max(0, parseInt(value) || 0);
    setTroopsData((prev) => ({
      ...prev,
      [type]: {
        ...prev[type],
        [tier]: count,
      },
    }));
  };

  // Handle setting event date
  const handleSetEventDate = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    setConfirmResetModal(true);
    setOnConfirmReset(() => async () => {
    setConfirmResetModal(false);
    try {
      const allianceRef = doc(db, "alliances", auth.currentUser.uid);
      await updateDoc(allianceRef, { eventDate, updatedAt: new Date() });
      await handleResetParticipations();
      setMessage("✅ Event date set and all participations reset!");
    } catch (error) {
      console.error("Error setting event date:", error);
      setMessage("Error: " + error.message);
    }
  });
  return;
  };

  // Handle toggling member participation
  const handleToggleMemberParticipation = async (userId, currentParticipation) => {
    try {
      const userRef = doc(db, "users", userId);
      await updateDoc(userRef, {
        eventParticipation: !currentParticipation,
      });
      setMembers(
        members.map((m) =>
          m.userId === userId ? { ...m, eventParticipation: !currentParticipation } : m
        )
      );
      setMessage("✅ Participation updated");
    } catch (error) {
      console.error("Error toggling participation:", error);
      setMessage("Error: " + error.message);
    }
  };

  // Handle resetting all participations
  const handleResetParticipations = async () => {
    try {
      const batch = writeBatch(db);
      members.forEach((m) => {
        const userRef = doc(db, "users", m.userId);
        batch.update(userRef, { eventParticipation: false });
      });
      await batch.commit();
      setMembers(members.map((m) => ({ ...m, eventParticipation: false })));
      setMessage("✅ All participations reset");
    } catch (error) {
      console.error("Error resetting participations:", error);
      setMessage("Error: " + error.message);
    }
  };

  // 🐻 NEW: toggle bear participation for a single user
  const handleToggleBearParticipation = async (userId, currentBearParticipation) => {
    try {
      const userRef = doc(db, "users", userId);
      await updateDoc(userRef, {
        bearParticipation: !currentBearParticipation,
      });
      setMembers(
        members.map((m) =>
          m.userId === userId
            ? { ...m, bearParticipation: !currentBearParticipation }
            : m
        )
      );
      setMessage("✅ Bear participation updated");
    } catch (error) {
      console.error("Error toggling bearParticipation:", error);
      setMessage("Error: " + error.message);
    }
  };

  // 🐻 NEW: save bear trap coords into alliance doc
  const handleSaveBearTrap = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) {
      setMessage("❌ Not authorized");
      return;
    }
    try {
      const allianceRef = doc(db, "alliances", auth.currentUser.uid);
      await updateDoc(allianceRef, {
        bearTrapX: parseInt(bearTrapX),
        bearTrapY: parseInt(bearTrapY),
        updatedAt: new Date(),
      });
      setMessage("✅ Bear trap location saved");
    } catch (error) {
      console.error("Error saving bear trap:", error);
      setMessage("Error: " + error.message);
    }
  };
  

  // Handle viewing member troops
  const handleViewTroops = (member) => {
    setSelectedMemberTroops(parseTroops(member.troopsData));
    setSelectedMember(member);
  };

  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setMessage("");

    try {
      const assignmentsRef = doc(
        db,
        `alliances/${auth.currentUser.uid}/reinforcementAssignments`,
        "current"
      );
      try {
        await deleteDoc(assignmentsRef);
      } catch (e) {
        // Ignore error if doc didn't exist
      }

      const shuffleInPlace = (arr) => {
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
      };

      const allocateFromComposition = (troopsComposition, toSend) => {
        const entries = [];
        let totalAvailable = 0;
        ["infantry", "cavalry", "archer"].forEach((type) => {
          const tiers = troopsComposition[type] || {};
          for (let tier = 1; tier <= 10; tier++) {
            const avail = Number(tiers[tier] || 0);
            if (avail > 0) {
              const powerPerUnit = TROOP_POWER[type]?.[tier] || 0;
              entries.push({ type, tier, avail, powerPerUnit, allocated: 0 });
              totalAvailable += avail;
            }
          }
        });

        if (toSend <= 0 || totalAvailable === 0) {
          return { allocation: { infantry: {}, cavalry: {}, archer: {} }, power: 0 };
        }

        let allocatedTotal = 0;
        for (const e of entries) {
          const share = Math.floor((e.avail / totalAvailable) * toSend);
          const give = Math.min(share, e.avail);
          e.allocated = give;
          allocatedTotal += give;
        }

        let leftover = toSend - allocatedTotal;
        if (leftover > 0) {
          entries.sort((a, b) => b.powerPerUnit - a.powerPerUnit);
          let idx = 0;
          while (leftover > 0 && idx < entries.length * 4) {
            const e = entries[idx % entries.length];
            if (e.allocated < e.avail) {
              e.allocated += 1;
              leftover -= 1;
            }
            idx++;
          }
        }

        const allocation = { infantry: {}, cavalry: {}, archer: {} };
        let power = 0;
        for (const e of entries) {
          allocation[e.type][e.tier] = e.allocated;
          power += e.allocated * e.powerPerUnit;
        }

        ["infantry", "cavalry", "archer"].forEach((type) => {
          for (let tier = 1; tier <= 10; tier++) {
            allocation[type][tier] = allocation[type][tier] || 0;
          }
        });

        return { allocation, power };
      };

      const stdDev = (arr) => {
        if (arr.length === 0) return 0;
        const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
        const varr = arr.reduce((s, x) => s + (x - mean) * (x - mean), 0) / arr.length;
        return Math.sqrt(varr);
      };

      const participatingMembers = members.filter((m) => m.eventParticipation);
      if (participatingMembers.length < 2) {
        setMessage("❌ At least two participating members required");
        setIsSimulating(false);
        return;
      }

      const basePlayers = participatingMembers.map((m) => {
        const troops = parseTroops(m.troopsData);
        const totalTroops = calculateTotalTroops(troops);
        const totalPower = calculateTroopPower(troops);
        return {
          id: m.userId,
          name: m.ingameName,
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          troops,
          totalTroops,
          totalPower,
          maxMarches: Math.max(1, Number(m.marches) || 1),
          marchCapacity: Number(m.marchCapacity) || Infinity,
          reinforcementCapacity: Number(m.reinforcementCapacity) || 0,
        };
      });

      const allIds = basePlayers.map((p) => p.id);
      const totalPower = basePlayers.reduce((s, p) => s + p.totalPower, 0);
      const totalTroops = basePlayers.reduce((s, p) => s + p.totalTroops, 0);
      const totalCapacity = basePlayers.reduce((s, p) => s + p.reinforcementCapacity, 0);
      const targetPower = totalPower / basePlayers.length;
      const globalCapacitySufficient = totalTroops <= totalCapacity;

      function subtractTroops(a, b) {
        const out = {};
        ["infantry", "cavalry", "archer"].forEach((type) => {
          out[type] = {};
          for (let t = 1; t <= 10; t++) {
            out[type][t] = Math.max(0, (a[type][t] || 0) - (b[type][t] || 0));
          }
        });
        return out;
      }

      function buildOneTry() {
        const players = basePlayers.map((p) => ({
          id: p.id,
          name: p.name,
          x: p.x,
          y: p.y,
          troops: JSON.parse(JSON.stringify(p.troops)),
          remainingTroops: p.totalTroops,
          marchesRemaining: p.maxMarches,
          marchCapacity: p.marchCapacity,
          reinforcementCapacity: p.reinforcementCapacity,
          sentTo: new Set(),
        }));

        const receivers = {};
        for (const p of players) {
          receivers[p.id] = {
            id: p.id,
            name: p.name,
            x: p.x,
            y: p.y,
            remainingCapacity: p.reinforcementCapacity,
            receivedTroops: 0,
            receivedPower: 0,
          };
        }

        const assignments = [];

        // PHASE 1: Even distribution across marches
        for (const sender of players) {
          if (sender.remainingTroops === 0) continue;

          const potentialReceivers = players.filter(
            p => p.id !== sender.id && receivers[p.id].remainingCapacity > 0
          );

          if (potentialReceivers.length === 0) continue;

          const maxPossibleMarches = Math.min(
            sender.marchesRemaining,
            potentialReceivers.length
          );

          if (maxPossibleMarches === 0) continue;

          const troopsPerMarch = Math.floor(sender.remainingTroops / maxPossibleMarches);

          potentialReceivers.sort((a, b) => 
            (receivers[a.id].receivedPower - receivers[b.id].receivedPower)
          );

          for (let i = 0; i < maxPossibleMarches && i < potentialReceivers.length; i++) {
            const r = potentialReceivers[i];

            let troopsToSend;
            if (i === maxPossibleMarches - 1) {
              troopsToSend = sender.remainingTroops;
            } else {
              troopsToSend = troopsPerMarch;
            }

            troopsToSend = Math.min(
              troopsToSend,
              sender.marchCapacity,
              receivers[r.id].remainingCapacity
            );

            if (troopsToSend <= 0) continue;

            const { allocation, power } = allocateFromComposition(sender.troops, troopsToSend);

            sender.troops = subtractTroops(sender.troops, allocation);
            sender.remainingTroops -= troopsToSend;
            sender.marchesRemaining -= 1;
            sender.sentTo.add(r.id);

            receivers[r.id].remainingCapacity -= troopsToSend;
            receivers[r.id].receivedTroops += troopsToSend;
            receivers[r.id].receivedPower += power;

            assignments.push({
              senderId: sender.id,
              senderName: sender.name,
              receiverId: r.id,
              receiverName: r.name,
              troopsSent: troopsToSend,
              troopsSentByType: allocation,
              powerSent: power,
              distance: Math.hypot(sender.x - r.x, sender.y - r.y) || 1,
            });

            if (sender.remainingTroops === 0) break;
          }
        }

        // PHASE 2: Cleanup - drain any remaining troops with power balancing
        let safety = 0;
        while (safety++ < 10000) {
          const sender = players
            .filter((s) => s.remainingTroops > 0 && s.marchesRemaining > 0)
            .sort((a, b) => b.remainingTroops - a.remainingTroops)[0];

          if (!sender) break;

          const receiverPowers = allIds
            .map(id => ({
              id,
              power: receivers[id].receivedPower,
              capacity: receivers[id].remainingCapacity
            }))
            .filter(r => 
              r.id !== sender.id &&
              r.capacity > 0 &&
              !sender.sentTo.has(r.id)
            )
            .sort((a, b) => a.power - b.power);

          if (receiverPowers.length === 0) {
            sender.marchesRemaining = 0;
            continue;
          }

          const targetReceiver = receiverPowers[0];
          const r = players.find(p => p.id === targetReceiver.id);

          const maxTroops = Math.min(
            sender.remainingTroops,
            sender.marchCapacity,
            receivers[r.id].remainingCapacity
          );

          if (maxTroops <= 0) {
            sender.sentTo.add(r.id);
            continue;
          }

          const { allocation, power } = allocateFromComposition(sender.troops, maxTroops);

          sender.troops = subtractTroops(sender.troops, allocation);
          sender.remainingTroops -= maxTroops;
          sender.marchesRemaining -= 1;
          sender.sentTo.add(r.id);

          receivers[r.id].remainingCapacity -= maxTroops;
          receivers[r.id].receivedTroops += maxTroops;
          receivers[r.id].receivedPower += power;

          assignments.push({
            senderId: sender.id,
            senderName: sender.name,
            receiverId: r.id,
            receiverName: r.name,
            troopsSent: maxTroops,
            troopsSentByType: allocation,
            powerSent: power,
            distance: Math.hypot(sender.x - r.x, sender.y - r.y) || 1,
          });
        }

        // Metrics
        const finalUnassigned = players
          .filter((p) => p.remainingTroops > 0)
          .map((p) => ({
            senderId: p.id,
            senderName: p.name,
            troopsLeft: p.remainingTroops,
            marchesLeft: p.marchesRemaining,
          }));
        const totalUnassigned = finalUnassigned.reduce((s, u) => s + u.troopsLeft, 0);
        const powersArr = allIds.map((id) => receivers[id].receivedPower || 0);
        const scoreStd = stdDev(powersArr);
        const gap = Math.max(...powersArr) - Math.min(...powersArr);

        return { assignments, finalUnassigned, totalUnassigned, scoreStd, gap };
      }

      const N_TRIES = 30;
      let best = null;
      for (let i = 0; i < N_TRIES; i++) {
        shuffleInPlace(basePlayers);
        const r = buildOneTry();
        if (
          !best ||
          r.totalUnassigned < best.totalUnassigned ||
          (r.totalUnassigned === best.totalUnassigned &&
            (r.scoreStd < best.scoreStd - 1e-6 ||
              (Math.abs(r.scoreStd - best.scoreStd) < 1e-6 && r.gap < best.gap)))
        ) {
          best = r;
        }
      }

      // SAVE TO FIREBASE (NO evenlySpitMarches)
      await setDoc(assignmentsRef, {
        assignments: best.assignments,
        finalUnassigned: best.finalUnassigned,
        totalUnassignedTroops: best.totalUnassigned,
        tries: N_TRIES,
        scoreStd: best.scoreStd,
        gap: best.gap,
        timestamp: serverTimestamp(),
      });

      setReinforcementAssignments({
        assignments: best.assignments,
        unassigned: best.finalUnassigned,
      });

      if (best.totalUnassigned === 0) {
        setMessage(
          `✅ Simulation complete. All castles emptied. Std dev ≈ ${best.scoreStd.toFixed(
            0
          )}, gap ≈ ${best.gap.toFixed(0)}.`
        );
      } else {
        const msgHead = `⚠️ ${best.finalUnassigned.length} sender(s) still have troops (${best.totalUnassigned}).`;
        const why = !globalCapacitySufficient
          ? "Not enough total capacity."
          : "March / edge limits prevented full unload.";
        setMessage(
          `${msgHead} ${why} Std dev ≈ ${best.scoreStd.toFixed(
            0
          )}, gap ≈ ${best.gap.toFixed(0)}.`
        );
      }
    } catch (err) {
      console.error("Simulation error:", err);
      setMessage("Error: " + err.message);
    } finally {
      setIsSimulating(false);
    }
  };



  // Calculate troop status for all players
  const calculateTroopStatus = () => {
    const troopStatus = members
      .filter((member) => member.eventParticipation)
      .map((member) => {
        const totalTroops = calculateTotalTroops(parseTroops(member.troopsData));
        const sentAssignments = reinforcementAssignments
          ? reinforcementAssignments.assignments.filter((a) => a.senderId === member.userId)
          : [];
        const troopsSent = sentAssignments.reduce((sum, a) => sum + a.troopsSent, 0);

        const receivedAssignments = reinforcementAssignments
          ? reinforcementAssignments.assignments.filter((a) => a.receiverId === member.userId)
          : [];
        const troopsReceived = receivedAssignments.reduce((sum, a) => sum + a.troopsSent, 0);
        const receivedPower = receivedAssignments.reduce((sum, a) => sum + a.powerSent, 0);

        const castleTroops = JSON.parse(JSON.stringify(parseTroops(member.troopsData)));
        sentAssignments.forEach((a) => {
          ["infantry", "cavalry", "archer"].forEach((type) => {
            for (let tier = 1; tier <= 10; tier++) {
              castleTroops[type][tier] -= a.troopsSentByType[type][tier] || 0;
            }
          });
        });

        const remainingTroops = totalTroops - troopsSent;
        const remainingPower = calculateTroopPower(castleTroops);
        const totalCastleTroops = remainingTroops + troopsReceived;
        const totalCastlePower = remainingPower + receivedPower;

        return {
          userId: member.userId,
          playerName: member.ingameName,
          remainingTroops,
          totalTroops,
          receivedTroops: troopsReceived,
          reinforcementCapacity: member.reinforcementCapacity || 0,
          receivedPower,
          totalCastlePower,
          totalCastleTroops,
          receivedAssignments,
          castleTroops,
          sentAssignments,
        };
      });
    return troopStatus;
  };

  // Reusable card + table wrappers for phone
  const Card = ({ children, className = "" }) => (
    <div className={`bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full ${className}`}>{children}</div>
  );

  const TableWrap = ({ children }) => (
    <div className="overflow-x-auto -mx-2 sm:mx-0">
      <div className="min-w-[640px] sm:min-w-0 px-2 sm:px-0">{children}</div>
    </div>
  );

  const Modal = ({ children }) => (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-3 z-50">
      <div className="bg-white text-gray-900 w-[92vw] sm:w-full max-w-lg max-h-[80vh] overflow-y-auto rounded-2xl shadow-md p-4 sm:p-6">
        {children}
      </div>
    </div>
  );

  const YesNoModal = ({ message, onYes, onNo }) => (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-3 z-50">
      <div className="bg-white text-gray-900 w-[92vw] sm:w-full max-w-md rounded-2xl shadow-md p-6 text-center">
        <p className="text-base sm:text-lg mb-4">{message}</p>
        <div className="flex justify-center gap-4">
          <button
            onClick={onYes}
            className="bg-green-600 text-white rounded-lg px-4 py-2 hover:bg-green-700 transition"
          >
            Yes
          </button>
          <button
            onClick={onNo}
            className="bg-red-600 text-white rounded-lg px-4 py-2 hover:bg-red-700 transition"
          >
            No
          </button>
        </div>
      </div>
    </div>
  );

  // 🐻 NEW: compute bear rally plan
  const computeBearPlan = () => {
    // bearTrapX/bearTrapY can be 0,0 so we don't early-return just because it's 0.
    // We'll always compute with whatever coords are set.
    // We'll just require at least 1 participant.
    const bearPlayers = members
      .filter(m => m.bearParticipation)
      .map(m => {
        const dist = Math.hypot(
          (Number(m.x) || 0) - (Number(bearTrapX) || 0),
          (Number(m.y) || 0) - (Number(bearTrapY) || 0)
        );
        return {
          userId: m.userId,
          name: m.ingameName || "N/A",
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          distance: dist,
          marches: Number(m.marches) || 0,           // total marches they can send
          marchCapacity: Number(m.marchCapacity) || 0,
          rallyCapacity: Number(m.rallyCapacity) || 0,
        };
      });
  
    if (bearPlayers.length === 0) {
      return {
        waves: [
          { startOffsetSec: 0, leaders: [] },
          { startOffsetSec: 90, leaders: [] },
          { startOffsetSec: 180, leaders: [] },
        ],
      };
    }
  
    // sort closer to trap first => they get earlier waves
    bearPlayers.sort((a, b) => a.distance - b.distance);
  
    const total = bearPlayers.length;
    const perWave = Math.ceil(total / 3);
  
    const wave1Leaders = bearPlayers.slice(0, perWave);
    const wave2Leaders = bearPlayers.slice(perWave, perWave * 2);
    const wave3Leaders = bearPlayers.slice(perWave * 2);
  
    return {
      waves: [
        { startOffsetSec: 0, leaders: wave1Leaders },
        { startOffsetSec: 90, leaders: wave2Leaders },
        { startOffsetSec: 180, leaders: wave3Leaders },
      ],
    };
  };
  
  // 🐻 NEW: full bear rally simulation (leaders + join assignments)
  const simulateBearHunt = () => {
    // Build leader waves from plan
    const plan = computeBearPlan();
    if (!plan || !plan.waves) {
      return { waves: [] };
    }

    // Build a quick lookup of all bear participants with mutable march tracking
    const bearPlayersMap = {};
    members
      .filter(m => m.bearParticipation)
      .forEach(m => {
        bearPlayersMap[m.userId] = {
          userId: m.userId,
          name: m.ingameName || "N/A",
          marchesLeft: Number(m.marches) || 0,        // how many marches they can still send
          marchCapacity: Number(m.marchCapacity) || 0,
          rallyCapacity: Number(m.rallyCapacity) || 0,
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
        };
      });

    // For each wave, we create rallies from leaders, then fill joiners
    const wavesSim = plan.waves.map(wave => {
      // 1. initialize rallies for this wave
      const rallies = wave.leaders.map(leader => {
        const leaderRef = bearPlayersMap[leader.userId];
        if (!leaderRef) return null;

        // Leader must spend 1 march to START the rally (he fills with his own troops first)
        // We'll assume he puts up to his own marchCapacity in it instantly.
        const leaderInitialTroops = Math.min(
          leaderRef.marchCapacity,
          leaderRef.rallyCapacity
        );

        // Consume 1 march from leader
        if (leaderRef.marchesLeft > 0 && leaderInitialTroops > 0) {
          leaderRef.marchesLeft -= 1;
        }

        return {
          leaderId: leaderRef.userId,
          leaderName: leaderRef.name,
          startOffsetSec: wave.startOffsetSec,
          // rally total cap and how much is filled so far
          rallyCapacity: leaderRef.rallyCapacity || 0,
          filledTroops: leaderInitialTroops,
          // we record contributions
          joins: [
            {
              userId: leaderRef.userId,
              name: leaderRef.name,
              troopsSent: leaderInitialTroops,
              isLeader: true,
            },
          ],
        };
      }).filter(Boolean); // remove nulls

      // 2. fill each rally with joiners
      // everyone else can send at most 1 march per rally, as long as they still have marchesLeft
      for (let r of rallies) {
        // keep looping until rally full or nobody can help
        let changed = true;
        while (changed) {
          changed = false;
          // sort join candidates by distance to the rally leader (closer first = faster arrival)
          const leaderInfo = bearPlayersMap[r.leaderId];
          const candidates = Object.values(bearPlayersMap)
            .filter(p => {
              // can't send twice from same person to SAME rally
              const alreadyJoined = r.joins.some(j => j.userId === p.userId);
              return (
                p.userId !== r.leaderId &&
                !alreadyJoined &&
                p.marchesLeft > 0 &&
                r.filledTroops < r.rallyCapacity &&
                p.marchCapacity > 0
              );
            })
            .map(p => {
              const dist = Math.hypot(
                (p.x || 0) - (leaderInfo.x || 0),
                (p.y || 0) - (leaderInfo.y || 0)
              );
              return { ...p, dist };
            })
            .sort((a, b) => a.dist - b.dist);

          if (candidates.length === 0) break;

          for (const cand of candidates) {
            if (r.filledTroops >= r.rallyCapacity) break;

            // this march can try to fill what's left
            const spaceLeft = r.rallyCapacity - r.filledTroops;
            const troopsToSend = Math.min(spaceLeft, cand.marchCapacity);

            if (troopsToSend > 0 && cand.marchesLeft > 0) {
              // consume 1 march from candidate
              cand.marchesLeft -= 1;
              bearPlayersMap[cand.userId].marchesLeft = cand.marchesLeft;

              r.filledTroops += troopsToSend;
              r.joins.push({
                userId: cand.userId,
                name: cand.name,
                troopsSent: troopsToSend,
                isLeader: false,
              });
              changed = true;
            }
          }
        }
      }

      return {
        startOffsetSec: wave.startOffsetSec,
        rallies,
      };
    });

    return { waves: wavesSim };
  };



  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-3 sm:p-4 w-full max-w-screen-sm sm:max-w-2xl mx-auto">
      <h2 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-center">Chief Dashboard</h2>

      {/* Tabs - scrollable on phone */}
      <div className="w-full overflow-x-auto mb-4 sm:mb-6">
        <div className="flex gap-2 sm:gap-3 whitespace-nowrap">
          {[
              ["home", "Home"],
              ["keys", "Keys"],
              ["troops", "Troops"],
              ["event", "Event Overview"],
              //["bear", "Bear Hunt 🐻"],      // 🐻 NEW
              ["reinforcements", "Reinforcements"],
              ["tips", "Tips"],
            ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 rounded-lg text-sm sm:text-base ${
                activeTab === id ? "bg-blue-600 text-white" : "bg-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "home" && (
        <div className="w-full space-y-6">
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3 sm:mb-4">Alliance Overview</h3>
            <p className="text-sm sm:text-base text-gray-800">Alliance Name: {alliance?.allianceName || "N/A"}</p>
            <p className="text-sm sm:text-base text-gray-800">Members Count: {membersCount}</p>
            <p className="text-sm sm:text-base text-gray-800">Event Date (Local): {formatDate(eventDate)}</p>
            <p className="text-sm sm:text-base text-gray-800">Event Date (UTC): {formatDate(eventDate, true)}</p>
          </Card>

          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3 sm:mb-4">Personal Info</h3>
            <p className="text-sm sm:text-base text-gray-800">In-Game Name: {ingameName}</p>
            <p className="text-sm sm:text-base text-gray-800">
              Coordinates: ({x}, {y})
            </p>
            <div className="flex items-center gap-2 mb-3">
              <input
                type="checkbox"
                checked={eventParticipation}
                onChange={(e) => {
                  setEventParticipation(e.target.checked);
                  handleToggleMemberParticipation(auth.currentUser.uid, eventParticipation);
                }}
                className="h-5 w-5"
              />
              <label className="text-sm font-medium">Participate in next event</label>
            </div>
            {/* <div className="flex items-center gap-2 mb-3">
              <input
                type="checkbox"
                checked={bearParticipation}
                onChange={(e) => {
                  setBearParticipation(e.target.checked);
                  handleToggleBearParticipation(auth.currentUser.uid, bearParticipation);
                }}
                className="h-5 w-5"
              />
              <label className="text-sm font-medium">Participate in Bear Hunt</label>
            </div> */}
            <h4 className="text-md font-semibold mt-4">🏰 Castle Coordinates</h4>
              <p className="text-xs sm:text-sm text-gray-600 mb-2">
                Enter your in-game castle coordinates (X, Y).
              </p>

              <form onSubmit={handleSaveCoordinates} className="flex flex-col gap-2 sm:gap-3 mt-2">
                <input
                  ref={xRef}
                  type="number"
                  inputMode="numeric"
                  placeholder="Enter your X coordinate"
                  value={x}
                  onFocus={(e) => {
                    if (e.target.value === "0") e.target.value = "";
                    requestAnimationFrame(() => {
                      const el = xRef.current;
                      if (el) {
                        const len = el.value.length;
                        el.setSelectionRange(len, len);
                      }
                    });
                  }}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === "" || isNaN(parseInt(raw, 10))) {
                      setX(0);
                      e.target.value = "0";
                    }
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const pos = e.target.selectionStart;
                    const parsed = parseInt(raw, 10);
                    setX(isNaN(parsed) ? 0 : parsed);
                    requestAnimationFrame(() => {
                      const el = xRef.current;
                      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                      if (el && pos != null) el.setSelectionRange(pos, pos);
                    });
                  }}
                  className="border p-2 rounded-lg"
                />

                <input
                  ref={yRef}
                  type="number"
                  inputMode="numeric"
                  placeholder="Enter your Y coordinate"
                  value={y}
                  onFocus={(e) => {
                    if (e.target.value === "0") e.target.value = "";
                    requestAnimationFrame(() => {
                      const el = yRef.current;
                      if (el) {
                        const len = el.value.length;
                        el.setSelectionRange(len, len);
                      }
                    });
                  }}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === "" || isNaN(parseInt(raw, 10))) {
                      setY(0);
                      e.target.value = "0";
                    }
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const pos = e.target.selectionStart;
                    const parsed = parseInt(raw, 10);
                    setY(isNaN(parsed) ? 0 : parsed);
                    requestAnimationFrame(() => {
                      const el = yRef.current;
                      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                      if (el && pos != null) el.setSelectionRange(pos, pos);
                    });
                  }}
                  className="border p-2 rounded-lg"
                />

                <button
                  type="submit"
                  className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
                >
                  Save Coordinates
                </button>
              </form>


            <div className="flex gap-3 mt-4">
              <button
                onClick={() => setShowEditProfile(!showEditProfile)}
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
            {showEditProfile && (
              <EditProfileForm
                currentName={ingameName}
                onSubmit={async ({ name, currentPassword, newPassword }) => {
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
                      const credential = EmailAuthProvider.credential(user.email, currentPassword);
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
                  } catch (error) {
                    console.error("Profile update error:", error);
                    setMessage("Error: " + error.message);
                  }
                }}
              />
            )}

          </Card>
        </div>
      )}

      {activeTab === "keys" && (
        <div className="w-full space-y-6">
          <Card>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleGenerateKeys();
              }}
              className="flex flex-col gap-2 sm:gap-3"
            >
              <h3 className="text-lg sm:text-xl font-semibold">Generate Keys</h3>
              <input
                ref={keyCountRef}
                type="number"
                inputMode="numeric"
                placeholder="Number of Keys"
                value={keyCount}
                min="1"
                onFocus={(e) => {
                  if (e.target.value === "0") e.target.value = "";
                  requestAnimationFrame(() => {
                    const el = keyCountRef.current;
                    if (el) {
                      const len = el.value.length;
                      el.setSelectionRange(len, len);
                    }
                  });
                }}
                onBlur={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === "" || isNaN(parseInt(raw, 10)) || parseInt(raw, 10) < 1) {
                    setKeyCount(1);
                    e.target.value = "1";
                  }
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  const pos = e.target.selectionStart;
                  const parsed = parseInt(raw, 10);
                  setKeyCount(isNaN(parsed) || parsed < 1 ? 1 : parsed);
                  requestAnimationFrame(() => {
                    const el = keyCountRef.current;
                    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                    if (el && pos != null) el.setSelectionRange(pos, pos);
                  });
                }}
                className="border p-2 rounded-lg"
              />

              <select value={role} onChange={(e) => setRole(e.target.value)} className="border p-2 rounded-lg">
                <option value="leader">Leader</option>
                <option value="member">Member</option>
              </select>
              <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition">
                Generate
              </button>
            </form>
          </Card>

          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Existing Keys</h3>
            {keys.length === 0 ? (
              <p className="text-sm sm:text-base text-gray-800">No keys generated yet.</p>
            ) : (
              <TableWrap>
                <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                  <thead>
                    <tr className="border-b">
                      <th className="p-2">Key</th>
                      <th className="p-2">Role</th>
                      <th className="p-2">Used</th>
                      <th className="p-2">Used By</th>
                      <th className="p-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((keyItem) => (
                      <tr key={keyItem.id} className="border-t">
                        <td className="p-2 font-mono">{keyItem.key}</td>
                        <td className="p-2">{keyItem.role}</td>
                        <td className="p-2">{keyItem.used ? "Yes" : "No"}</td>
                        <td className="p-2">{keyItem.ingameName}</td>
                        <td className="p-2 flex flex-wrap gap-2">
                          {/* 🗑️ Keep the Remove button always visible */}
                          <button
                            onClick={() => handleDeleteKey(keyItem.id)}
                            className="bg-red-600 text-white rounded-lg px-2 py-1 hover:bg-red-700 transition"
                          >
                            Remove
                          </button>

                          {/* 🔼 Promote / Demote used keys (chief only) */}
                          {keyItem.used && keyItem.usedBy && (
                            <>
                              {keyItem.role === "leader" ? (
                                <button
                                  onClick={() => handleChangeMemberRole(keyItem.usedBy, "member", keyItem.id)}
                                  className="bg-orange-600 text-white rounded-lg px-2 py-1 hover:bg-orange-700 transition"
                                >
                                  Make Member
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleChangeMemberRole(keyItem.usedBy, "leader", keyItem.id)}
                                  className="bg-purple-600 text-white rounded-lg px-2 py-1 hover:bg-purple-700 transition"
                                >
                                  Make Leader
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {activeTab === "troops" && (
        <TroopsTab
          initialTroopsData={troopsData}
          initialMarches={marches}
          initialReinforcementCapacity={reinforcementCapacity}
          initialMarchCapacity={marchCapacity}
          initialRallyCapacity={rallyCapacity}
          setHelpPopup={setHelpPopup}
          setMessage={setMessage}
          calculateTotalTroops={calculateTotalTroops}
          calculateTroopPower={calculateTroopPower}
          calculateTroopsByType={calculateTroopsByType}
          toRomanNumeral={toRomanNumeral}
          onSaveTroops={async (newTroopsData) => {
            // this is basically your old handleSaveTroops body, but using newTroopsData instead of troopsData
            if (!auth.currentUser) {
              setMessage("❌ Not authorized");
              return;
            }
            const troopsStr = [];
            ["infantry", "cavalry", "archer"].forEach((type) => {
              for (let tier = 1; tier <= 10; tier++) {
                const count = newTroopsData[type][tier];
                if (count > 0) {
                  troopsStr.push(`${type}:${tier}:${count}`);
                }
              }
            });

            try {
              const userRef = doc(db, "users", auth.currentUser.uid);
              await updateDoc(userRef, {
                troopsData: troopsStr.join(","),
                updatedAt: new Date(),
              });
              // also sync parent state so other tabs see updated info
              setTroopsData(newTroopsData);
              setMessage("✅ Troops saved successfully!");
            } catch (error) {
              console.error("Error saving troops:", error);
              setMessage("Error: " + error.message);
            }
          }}
          onSaveUserData={async ({ marches, reinforcementCapacity, marchCapacity, rallyCapacity }) => {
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

              // sync parent so other tabs show it live
              setMarches(marches);
              setReinforcementCapacity(reinforcementCapacity);
              setMarchCapacity(marchCapacity);
              setRallyCapacity(rallyCapacity);

              setMessage("✅ User data updated successfully!");
            } catch (error) {
              console.error("Error updating user data:", error);
              setMessage("Error: " + error.message);
            }
          }}
        />
      )}




      {activeTab === "event" && (
        <div className="w-full space-y-6">
          <Card>
            <form onSubmit={handleSetEventDate} className="flex flex-col gap-3">
              <h3 className="text-lg sm:text-xl font-semibold">Set Event Date</h3>
              <input
                type="datetime-local"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="border p-2 rounded-lg w-full"
                min={getMinDateTime()}
              />
              <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition">
                Set Date
              </button>
            </form>
          </Card>

          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Member Participation</h3>
            {members.length === 0 ? (
              <p className="text-sm sm:text-base text-gray-800">No members yet.</p>
            ) : (
              <TableWrap>
                <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                  <thead>
                    <tr>
                      <th className="p-2">Name</th>
                      <th className="p-2">Role</th>
                      <th className="p-2">Participating</th>
                      <th className="p-2">Distance from Chief (km)</th>
                      <th className="p-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => {
                      const distance = Math.hypot(member.x - x, member.y - y);
                      const isFar = distance > 30;
                      return (
                        <tr key={member.userId} className="border-t">
                          <td className="p-2">{member.ingameName}</td>
                          <td className="p-2">{member.role.charAt(0).toUpperCase() + member.role.slice(1)}</td>
                          <td className="p-2">{member.eventParticipation ? "Yes" : "No"}</td>
                          <td className="p-2">
                            {distance.toFixed(2)}
                            {isFar && <span className="ml-2 text-yellow-600">⚠️</span>}
                          </td>
                          <td className="p-2 flex flex-wrap gap-2">
                            <button
                              onClick={() => handleToggleMemberParticipation(member.userId, member.eventParticipation)}
                              className={`rounded-lg px-2 py-1 transition ${
                                member.eventParticipation
                                  ? "bg-yellow-600 text-white hover:bg-yellow-700"
                                  : "bg-green-600 text-white hover:bg-green-700"
                              }`}
                            >
                              {member.eventParticipation ? "Remove" : "Participate"}
                            </button>
                            <button
                              onClick={() => handleViewTroops(member)}
                              className="bg-blue-600 text-white rounded-lg px-2 py-1 hover:bg-blue-700 transition"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>

          <button
            onClick={handleRunSimulation}
            disabled={isSimulating || members.filter((m) => m.eventParticipation).length < 2}
            className={`bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition w-full ${
              isSimulating || members.filter((m) => m.eventParticipation).length < 2
                ? "opacity-50 cursor-not-allowed"
                : ""
            }`}
          >
            {isSimulating ? "Running..." : "Run Reinforcement Simulation"}
          </button>


          {confirmResetModal && (
            <YesNoModal
              message="Do you want to reset participation for all members?"
              onYes={onConfirmReset}
              onNo={() => setConfirmResetModal(false)}
            />
          )}

        </div>
      )}

      {activeTab === "bear" && (
        <div className="w-full space-y-6">
          {/* Bear Trap Settings */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">🐻 Bear Trap Setup</h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-3">
              Set the bear trap location. Rallies walk from the leader's castle to this point.
            </p>
            <form onSubmit={handleSaveBearTrap} className="flex flex-col gap-2 sm:gap-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-gray-800 mb-1">
                    Bear Trap X
                  </label>
                  <input
                    ref={bearTrapXRef}
                    type="number"
                    inputMode="numeric"
                    className="border p-2 rounded-lg w-full"
                    value={bearTrapX}
                    onFocus={(e) => {
                      if (e.target.value === "0") e.target.value = "";
                      requestAnimationFrame(() => {
                        const el = bearTrapXRef.current;
                        if (el) {
                          const len = el.value.length;
                          el.setSelectionRange(len, len);
                        }
                      });
                    }}
                    onBlur={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === "" || isNaN(parseInt(raw, 10))) {
                        setBearTrapX(0);
                        e.target.value = "0";
                      }
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const pos = e.target.selectionStart;
                      const parsed = parseInt(raw, 10);
                      setBearTrapX(isNaN(parsed) ? 0 : parsed);
                      requestAnimationFrame(() => {
                        const el = bearTrapXRef.current;
                        if (el && document.activeElement !== el)
                          el.focus({ preventScroll: true });
                        if (el && pos != null) el.setSelectionRange(pos, pos);
                      });
                    }}
                  />
                </div>

                <div className="flex-1">
                  <label className="block text-sm font-medium text-gray-800 mb-1">
                    Bear Trap Y
                  </label>
                  <input
                    ref={bearTrapYRef}
                    type="number"
                    inputMode="numeric"
                    className="border p-2 rounded-lg w-full"
                    value={bearTrapY}
                    onFocus={(e) => {
                      if (e.target.value === "0") e.target.value = "";
                      requestAnimationFrame(() => {
                        const el = bearTrapYRef.current;
                        if (el) {
                          const len = el.value.length;
                          el.setSelectionRange(len, len);
                        }
                      });
                    }}
                    onBlur={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === "" || isNaN(parseInt(raw, 10))) {
                        setBearTrapY(0);
                        e.target.value = "0";
                      }
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const pos = e.target.selectionStart;
                      const parsed = parseInt(raw, 10);
                      setBearTrapY(isNaN(parsed) ? 0 : parsed);
                      requestAnimationFrame(() => {
                        const el = bearTrapYRef.current;
                        if (el && document.activeElement !== el)
                          el.focus({ preventScroll: true });
                        if (el && pos != null) el.setSelectionRange(pos, pos);
                      });
                    }}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
              >
                Save Bear Trap Location
              </button>
            </form>
          </Card>

          {/* Bear Participants Table */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Participants (Bear Hunt)</h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-3">
              Toggle who is active. Closer players should start rallies in Wave 1.
            </p>

            {members.length === 0 ? (
              <p className="text-sm sm:text-base text-gray-800">No members yet.</p>
            ) : (
              <TableWrap>
                <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                  <thead>
                    <tr>
                      <th className="p-2">Name</th>
                      <th className="p-2">Role</th>
                      <th className="p-2">Bear?</th>
                      <th className="p-2">Dist to Trap (km)</th>
                      <th className="p-2">Marches / Cap</th>
                      <th className="p-2">Rally Cap</th>
                      <th className="p-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => {
                      // distance to trap for info
                      const dist = Math.hypot(
                        (member.x || 0) - (bearTrapX || 0),
                        (member.y || 0) - (bearTrapY || 0)
                      );
                      return (
                        <tr key={member.userId} className="border-t">
                          <td className="p-2">{member.ingameName}</td>
                          <td className="p-2">
                            {member.role.charAt(0).toUpperCase() + member.role.slice(1)}
                          </td>
                          <td className="p-2">{member.bearParticipation ? "Yes" : "No"}</td>
                          <td className="p-2">{dist.toFixed(2)}</td>
                          <td className="p-2">
                            {member.marches || 0} / {member.marchCapacity || 0}
                          </td>
                          <td className="p-2">{member.rallyCapacity || 0}</td>
                          <td className="p-2 flex flex-wrap gap-2">
                            <button
                              onClick={() =>
                                handleToggleBearParticipation(
                                  member.userId,
                                  member.bearParticipation || false
                                )
                              }
                              className={`rounded-lg px-2 py-1 transition ${
                                member.bearParticipation
                                  ? "bg-yellow-600 text-white hover:bg-yellow-700"
                                  : "bg-green-600 text-white hover:bg-green-700"
                              }`}
                            >
                              {member.bearParticipation ? "Remove" : "Join"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>

          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">🐻 Bear Rally Simulation</h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-4">
              This assigns who starts each rally and who joins it, per wave. It respects march limits and rally capacity.
            </p>

            <button
              onClick={() => {
                setIsBearSimulating(true);
                try {
                  const result = simulateBearHunt();
                  setBearSimulation(result);
                  setMessage("✅ Bear simulation ready");
                } catch (err) {
                  console.error("Bear sim error:", err);
                  setMessage("Error: " + err.message);
                } finally {
                  setIsBearSimulating(false);
                }
              }}
              disabled={isBearSimulating || members.filter(m => m.bearParticipation).length < 1}
              className={`bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition w-full ${
                isBearSimulating || members.filter(m => m.bearParticipation).length < 1
                  ? "opacity-50 cursor-not-allowed"
                  : ""
              }`}
            >
              {isBearSimulating ? "Simulating..." : "Run Bear Rally Simulation"}
            </button>
          </Card>

          {bearSimulation && (
            <Card>
              <h3 className="text-lg sm:text-xl font-semibold mb-3">🐻 Rally Assignments</h3>
              <p className="text-xs sm:text-sm text-gray-600 mb-4">
                Each block = one rally. Leader creates it at the indicated time. Everyone listed sends ONE march there during the 5-minute gather.
              </p>

              {bearSimulation.waves.length === 0 ? (
                <p className="text-sm text-gray-800">No waves.</p>
              ) : (
                bearSimulation.waves.map((wave, wIdx) => (
                  <div key={wIdx} className="mb-6">
                    <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">
                      Wave {wIdx + 1} — start at T+{wave.startOffsetSec}s
                    </h4>

                    {wave.rallies.length === 0 ? (
                      <p className="text-sm text-gray-600 mb-2">No rallies in this wave.</p>
                    ) : (
                      wave.rallies.map((rally, rIdx) => (
                        <div
                          key={rIdx}
                          className="border border-gray-300 rounded-xl p-3 sm:p-4 mb-4 bg-gray-50"
                        >
                          <p className="text-sm sm:text-base font-semibold text-gray-900 mb-2">
                            Leader {rally.leaderName} starts rally at T+{rally.startOffsetSec}s
                          </p>
                          <p className="text-xs sm:text-sm text-gray-700 mb-3">
                            Capacity {rally.filledTroops}/{rally.rallyCapacity} troops gathered
                          </p>

                            <TableWrap>
                              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                                <thead>
                                  <tr>
                                    <th className="p-2">Player</th>
                                    <th className="p-2">Troops Sent (≈1 march)</th>
                                    <th className="p-2">Leader?</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rally.joins.map((join, jIdx) => (
                                    <tr key={jIdx} className="border-t">
                                      <td className="p-2 font-semibold">{join.name}</td>
                                      <td className="p-2">{join.troopsSent}</td>
                                      <td className="p-2">{join.isLeader ? "Yes" : "No"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </TableWrap>
                        </div>
                      ))
                    )}
                  </div>
                ))
              )}
            </Card>
          )}



          {/* Wave Plan */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Wave Plan (Auto)</h3>
            <p className="text-xs sm:text-sm text-gray-600 mb-4">
              We launch 3 waves of rallies. Each leader creates a rally at the shown time.
              Everyone else sends 1 full march to each active rally during its 5-minute timer.
            </p>
            {(() => {
              const localPlan = computeBearPlan();
              return (
                <Card>
                  <h3 className="text-lg sm:text-xl font-semibold mb-3">Wave Plan (Auto)</h3>
                  <p className="text-xs sm:text-sm text-gray-600 mb-4">
                    We launch 3 waves of rallies. Each leader creates a rally at the shown time.
                    Everyone else sends 1 full march to each active rally during its 5-minute timer.
                  </p>

                  {(!localPlan || !localPlan.waves) ? (
                    <p className="text-sm text-gray-800">Not enough data yet.</p>
                  ) : (
                    <>
                      {localPlan.waves.map((wave, idx) => (
                        <div key={idx} className="mb-6">
                          <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">
                            Wave {idx + 1} — start at T+{wave.startOffsetSec}s
                          </h4>

                          {wave.leaders.length === 0 ? (
                            <p className="text-sm text-gray-600 mb-2">
                              No rally leaders assigned.
                            </p>
                          ) : (
                            <TableWrap>
                              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                                <thead>
                                  <tr>
                                    <th className="p-2">Leader</th>
                                    <th className="p-2">Dist to Trap (km)</th>
                                    <th className="p-2">March Cap</th>
                                    <th className="p-2">Rally Cap</th>
                                    <th className="p-2">Instruction</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {wave.leaders.map((p) => (
                                    <tr key={p.userId} className="border-t">
                                      <td className="p-2 font-semibold">{p.name}</td>
                                      <td className="p-2">{p.distance.toFixed(2)}</td>
                                      <td className="p-2">{p.marchCapacity}</td>
                                      <td className="p-2">{p.rallyCapacity}</td>
                                      <td className="p-2 text-xs sm:text-sm text-gray-700">
                                        {`Create rally at T+${wave.startOffsetSec}s and fill with up to your march capacity. Others join you.`}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </TableWrap>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </Card>
              );
            })()}

            {(!bearPlan || !bearPlan.waves) ? (
              <p className="text-sm text-gray-800">Not enough data yet.</p>
            ) : (
              <>
                {bearPlan.waves.map((wave, idx) => (
                  <div key={idx} className="mb-6">
                    <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">
                      Wave {idx + 1} — start at T+{wave.startOffsetSec}s
                    </h4>

                    {wave.leaders.length === 0 ? (
                      <p className="text-sm text-gray-600 mb-2">
                        No rally leaders assigned.
                      </p>
                    ) : (
                      <TableWrap>
                        <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                          <thead>
                            <tr>
                              <th className="p-2">Leader</th>
                              <th className="p-2">Dist to Trap (km)</th>
                              <th className="p-2">March Cap</th>
                              <th className="p-2">Rally Cap</th>
                              <th className="p-2">Instruction</th>
                            </tr>
                          </thead>
                          <tbody>
                            {wave.leaders.map((p) => (
                              <tr key={p.userId} className="border-t">
                                <td className="p-2 font-semibold">{p.name}</td>
                                <td className="p-2">{p.distance.toFixed(2)}</td>
                                <td className="p-2">{p.marchCapacity}</td>
                                <td className="p-2">{p.rallyCapacity}</td>
                                <td className="p-2 text-xs sm:text-sm text-gray-700">
                                  {`Create rally at T+${wave.startOffsetSec}s and fill with up to your march capacity. Others join you.`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableWrap>
                    )}
                  </div>
                ))}
              </>
            )}
          </Card>
        </div>
      )}


      {activeTab === "reinforcements" && (
        <div className="w-full">
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">🛡️ Personal Reinforcements Summary</h3>

            <h4 className="text-base sm:text-lg font-medium mb-2 text-green-700">➤ Troops You Must Send</h4>
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              These are the players you need to reinforce. Make sure you <strong>send exactly the listed amount</strong>.
            </p>

            {/* Equalize hint when ALL of the player's marches are evenly split (≤10 troop margin) */}
            {(() => {
              const assigns = reinforcementAssignments?.assignments || [];
              const mySends = assigns.filter(a => a.senderId === auth.currentUser.uid);

              if (mySends.length === 0) return null;

              // Read planned march count from members collection (your page already loads members)
              const me = (members || []).find(m => m.userId === auth.currentUser.uid);
              const planned = Number(me?.marches);
              if (!Number.isFinite(planned) || planned <= 0) return null;

              // Must have used ALL planned marches (strict)
              const used = mySends.length;
              if (used !== planned) return null;

              // Strict within-10 check across ALL marches (not just min/max)
              const amounts = mySends.map(m => Number(m.troopsSent) || 0);
              for (let i = 0; i < amounts.length; i++) {
                for (let j = i + 1; j < amounts.length; j++) {
                  if (Math.abs(amounts[i] - amounts[j]) > 10) {
                    return null; // any pair exceeds 10 → no hint
                  }
                }
              }

              const total = amounts.reduce((s, x) => s + x, 0);
              // Prefer the most common amount for clarity, else show rounded average
              const freq = {};
              amounts.forEach(x => { freq[x] = (freq[x] || 0) + 1; });
              const mostCommon = Number(Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0]);
              const perMarch = Number.isFinite(mostCommon) ? mostCommon : Math.round(total / used);

              return (
                <div className="bg-yellow-50 border-l-4 border-yellow-500 p-3 sm:p-4 rounded shadow-sm mb-6 mt-2">
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 text-2xl">💡</div>
                    <div className="flex-1 min-w-0">
                      <h5 className="text-sm sm:text-base font-semibold text-yellow-800 mb-1">
                        Tip: Use the “Equalize” button
                      </h5>
                      <p className="text-xs sm:text-sm text-yellow-700 mb-1">
                        All <strong>{used}</strong> of your marches are around{" "}
                        <strong>{perMarch.toLocaleString()}</strong> troops each.
                      </p>
                      <p className="text-xs sm:text-sm text-yellow-700">
                        In the game’s deploy screen, tap <strong className="text-yellow-900">⚖️ Equalize</strong> to auto‑split{" "}
                        <strong>{total.toLocaleString()}</strong> troops equally across your marches.
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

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
                      .filter((a) => a.senderId === auth.currentUser.uid)
                      .map((assignment, index) => (
                        <tr key={index} className="border-t">
                          <td className="p-2 font-semibold">{assignment.receiverName}</td>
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
                            Send <strong>{assignment.troopsSent}</strong> troops to{" "}
                            <strong>{assignment.receiverName}</strong>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>

            <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">➤ Troops You Will Receive</h4>
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              The following players will send reinforcements to you. <strong>Do not send troops to them</strong>.
            </p>

            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 mb-4">
                <thead>
                  <tr>
                    <th className="p-2">Sender</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reinforcementAssignments &&
                    reinforcementAssignments.assignments
                      .filter((a) => a.receiverId === auth.currentUser.uid)
                      .map((assignment, index) => (
                        <tr key={index} className="border-t">
                          <td className="p-2 font-semibold">{assignment.senderName}</td>
                          <td
                            className="p-2 cursor-pointer text-blue-600 hover:underline"
                            onClick={() => setSelectedAssignment(assignment)}
                          >
                            You will receive <strong>{assignment.troopsSent}</strong> troops from{" "}
                            <strong>{assignment.senderName}</strong>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>

            <h3 className="text-lg sm:text-xl font-semibold mt-6 mb-3">📊 Troop Status Overview</h3>
            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
                <thead>
                  <tr>
                    <th className="p-2">Player Name</th>
                    <th className="p-2">Troops in Castle / Total</th>
                    <th className="p-2">Received Troops / Capacity</th>
                    <th className="p-2">Power</th>
                  </tr>
                </thead>
                <tbody>
                  {calculateTroopStatus().map((status) => (
                    <tr key={status.userId} className="border-t">
                      <td className="p-2 font-semibold">{status.playerName}</td>
                      <td
                        className="p-2 cursor-pointer text-blue-600 hover:underline"
                        onClick={() => setSelectedTroopPopup(status)}
                      >
                        {`${status.remainingTroops} / ${status.totalTroops}`}
                      </td>
                      <td
                        className={`p-2 ${
                          status.receivedTroops > 0 ? "cursor-pointer text-blue-600 hover:underline" : ""
                        }`}
                        onClick={() => status.receivedTroops > 0 && setSelectedReceivedTroops(status)}
                      >
                        {`${status.receivedTroops} / ${status.reinforcementCapacity}`}
                      </td>
                      <td
                        className={`p-2 ${
                          status.receivedTroops > 0 ? "cursor-pointer text-blue-600 hover:underline" : ""
                        }`}
                        onClick={() => status.receivedTroops > 0 && setSelectedReceivedPower(status)}
                      >
                        {status.receivedPower.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>

            {showEqualizeHelp && (
            <div 
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
              onClick={() => setShowEqualizeHelp(false)}
            >
              <div 
                className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                  <div className="px-4 sm:px-5 py-3 border-b flex items-center justify-between flex-shrink-0">
                    <h4 className="text-base sm:text-lg font-semibold">How to Equalize Troops</h4>
                    <button
                      onClick={() => setShowEqualizeHelp(false)}
                      className="text-gray-500 hover:text-gray-700 text-2xl leading-none font-bold flex-shrink-0 ml-2"
                      aria-label="Close"
                    >
                      ×
                    </button>
                  </div>
                  <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
                    <p className="text-sm text-gray-700">
                      All your marches have the same troop count, so the in‑game{" "}
                      <strong>Equalize</strong> button can fill them for you automatically.
                    </p>
                    <ol className="list-decimal ml-5 space-y-1 text-sm text-gray-700">
                      <li>Open the Deploy screen for your march.</li>
                      <li>Tap the <strong>⚖️ Equalize</strong> button.</li>
                    </ol>
                    <div className="rounded border bg-gray-50 p-2 sm:p-3">
                      <img
                        src={"/help/equalize.jpg"}
                        alt="Where to find the Equalize button"
                        className="w-full h-auto rounded object-contain max-h-80"
                      />
                    </div>
                  </div>
                  <div className="px-4 sm:px-5 py-3 border-t flex justify-end flex-shrink-0">
                    <button
                      onClick={() => setShowEqualizeHelp(false)}
                      className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 font-medium"
                    >
                      Got it
                    </button>
                  </div>
                </div>
              </div>
            )}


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



      {/* ------- Modals (phone-safe) ------- */}

      {selectedTroopPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedTroopPopup(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              {selectedTroopPopup.playerName}'s Castle Troops Overview
            </h3>

            <div className="flex flex-wrap gap-2 mb-3">
              <button
                onClick={() => setSelectedTroopPopup({ ...selectedTroopPopup, activeTab: "remaining" })}
                className={`px-3 py-2 rounded-lg text-sm ${
                  selectedTroopPopup.activeTab === "remaining" ? "bg-blue-600 text-white" : "bg-gray-200"
                }`}
              >
                Remaining Troops
              </button>
              {(() => {
                const grouped = selectedTroopPopup.sentAssignments.reduce((acc, a) => {
                  if (!acc[a.receiverName]) {
                    acc[a.receiverName] = {
                      receiverName: a.receiverName,
                      troopsSent: 0,
                      powerSent: 0,
                      troopsSentByType: {
                        infantry: Array(11).fill(0),
                        cavalry: Array(11).fill(0),
                        archer: Array(11).fill(0),
                      },
                    };
                  }
                  acc[a.receiverName].troopsSent += a.troopsSent;
                  acc[a.receiverName].powerSent += a.powerSent;
                  ["infantry", "cavalry", "archer"].forEach((type) => {
                    for (let tier = 1; tier <= 10; tier++) {
                      acc[a.receiverName].troopsSentByType[type][tier] += a.troopsSentByType[type][tier] || 0;
                    }
                  });
                  return acc;
                }, {});
                return Object.values(grouped).map((g, i) => (
                  <button
                    key={i}
                    onClick={() => setSelectedTroopPopup({ ...selectedTroopPopup, activeTab: g.receiverName })}
                    className={`px-3 py-2 rounded-lg text-sm ${
                      selectedTroopPopup.activeTab === g.receiverName ? "bg-blue-600 text-white" : "bg-gray-200"
                    }`}
                  >
                    Sent to {g.receiverName}
                  </button>
                ));
              })()}
            </div>

            {selectedTroopPopup.activeTab === "remaining" && (
              <>
                <p className="text-sm sm:text-base text-gray-800">
                  Total Remaining: {selectedTroopPopup.remainingTroops}, Power:{" "}
                  {calculateTroopPower(selectedTroopPopup.castleTroops).toFixed(2)}
                </p>
                <TableWrap>
                  <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 my-3">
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
                          <td className="p-2">{selectedTroopPopup.castleTroops.infantry[tier]}</td>
                          <td className="p-2">{selectedTroopPopup.castleTroops.cavalry[tier]}</td>
                          <td className="p-2">{selectedTroopPopup.castleTroops.archer[tier]}</td>
                        </tr>
                      ))}
                      <tr className="border-t font-semibold">
                        <td className="p-2">Total</td>
                        <td className="p-2">{calculateTroopsByType(selectedTroopPopup.castleTroops).infantry}</td>
                        <td className="p-2">{calculateTroopsByType(selectedTroopPopup.castleTroops).cavalry}</td>
                        <td className="p-2">{calculateTroopsByType(selectedTroopPopup.castleTroops).archer}</td>
                      </tr>
                    </tbody>
                  </table>
                </TableWrap>
              </>
            )}

            {(() => {
              const grouped = selectedTroopPopup.sentAssignments.reduce((acc, a) => {
                if (!acc[a.receiverName]) {
                  acc[a.receiverName] = {
                    receiverName: a.receiverName,
                    troopsSent: 0,
                    powerSent: 0,
                    troopsSentByType: {
                      infantry: Array(11).fill(0),
                      cavalry: Array(11).fill(0),
                      archer: Array(11).fill(0),
                    },
                  };
                }
                acc[a.receiverName].troopsSent += a.troopsSent;
                acc[a.receiverName].powerSent += a.powerSent;
                ["infantry", "cavalry", "archer"].forEach((type) => {
                  for (let tier = 1; tier <= 10; tier++) {
                    acc[a.receiverName].troopsSentByType[type][tier] += a.troopsSentByType[type][tier] || 0;
                  }
                });
                return acc;
              }, {});
              return Object.values(grouped).map(
                (g) =>
                  selectedTroopPopup.activeTab === g.receiverName && (
                    <div key={g.receiverName}>
                      <p className="text-sm sm:text-base text-gray-800">
                        Sent to {g.receiverName}: {g.troopsSent}, Power: {g.powerSent.toFixed(2)}
                      </p>
                      <TableWrap>
                        <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 my-3">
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
                                <td className="p-2">{g.troopsSentByType.infantry[tier] || 0}</td>
                                <td className="p-2">{g.troopsSentByType.cavalry[tier] || 0}</td>
                                <td className="p-2">{g.troopsSentByType.archer[tier] || 0}</td>
                              </tr>
                            ))}
                            <tr className="border-t font-semibold">
                              <td className="p-2">Total</td>
                              <td className="p-2">{calculateTroopsByType(g.troopsSentByType).infantry}</td>
                              <td className="p-2">{calculateTroopsByType(g.troopsSentByType).cavalry}</td>
                              <td className="p-2">{calculateTroopsByType(g.troopsSentByType).archer}</td>
                            </tr>
                          </tbody>
                        </table>
                      </TableWrap>
                    </div>
                  )
              );
            })()}
            <button onClick={() => setSelectedTroopPopup(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}

      {selectedMemberTroops && (
        <Modal>
          <h3 className="text-lg sm:text-xl font-semibold mb-2">
            {selectedMember.ingameName}'s Troops (Total: {calculateTotalTroops(selectedMemberTroops)} troops, Power:{" "}
            {calculateTroopPower(selectedMemberTroops)})
          </h3>
          <div className="text-xs sm:text-sm space-y-0.5 mb-2 text-gray-800">
            <p>Marches: {selectedMember.marches}</p>
            <p>March Capacity: {selectedMember.marchCapacity}</p>
            <p>Reinforcement Capacity: {selectedMember.reinforcementCapacity}</p>
            <p>
              Coordinates: ({selectedMember.x}, {selectedMember.y})
            </p>
          </div>
          <TableWrap>
            <table className="w-full text-left text-[13px] sm:text-sm text-gray-900">
              <thead>
                <tr>
                  <th className="p-2 border-b text-left">Tier</th>
                  <th className="p-2 border-b text-left">Infantry</th>
                  <th className="p-2 border-b text-left">Cavalry</th>
                  <th className="p-2 border-b text-left">Archer</th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((tier) => (
                  <tr key={tier} className="border-b">
                    <td className="p-2">{toRomanNumeral(tier)}</td>
                    <td className="p-2">{selectedMemberTroops.infantry[tier]}</td>
                    <td className="p-2">{selectedMemberTroops.cavalry[tier]}</td>
                    <td className="p-2">{selectedMemberTroops.archer[tier]}</td>
                  </tr>
                ))}
                <tr className="border-t font-semibold">
                  <td className="p-2">Total</td>
                  <td className="p-2">{calculateTroopsByType(selectedMemberTroops).infantry}</td>
                  <td className="p-2">{calculateTroopsByType(selectedMemberTroops).cavalry}</td>
                  <td className="p-2">{calculateTroopsByType(selectedMemberTroops).archer}</td>
                </tr>
              </tbody>
            </table>
          </TableWrap>
          <button
            onClick={() => {
              setSelectedMemberTroops(null);
              setSelectedMember(null);
            }}
            className="bg-red-600 text-white rounded-lg py-2 w-full mt-2"
          >
            Close
          </button>
        </Modal>
      )}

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

      {selectedReceivedTroops && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedReceivedTroops(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              Reinforcements to {selectedReceivedTroops.playerName} (Total: {selectedReceivedTroops.receivedTroops} troops)
            </h3>
            <TableWrap>
              <table className="w-full text-left text-[13px] sm:text-sm text-gray-900 mb-3">
                <thead>
                  <tr>
                    <th className="p-2">Sender</th>
                    <th className="p-2">Troops Sent</th>
                    <th className="p-2">Power Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedReceivedTroops.receivedAssignments.map((assignment, index) => (
                    <tr key={index} className="border-t">
                      <td
                        className="p-2 cursor-pointer text-blue-600 hover:underline"
                        onClick={() => {
                          setPendingReceivedTroops(selectedReceivedTroops); // Remember the current received troops view
                          setSelectedReceivedTroops(null); // Close the first modal
                          setSelectedAssignment(assignment); // Open the second modal
                        }}
                      >
                        {assignment.senderName}
                      </td>
                      <td className="p-2">{assignment.troopsSent}</td>
                      <td className="p-2">{assignment.powerSent.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <button onClick={() => setSelectedReceivedTroops(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}


      {selectedAssignment && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            setSelectedAssignment(null); // Close the current assignment modal
            if (pendingReceivedTroops) { // If we came from a received troops modal
              setSelectedReceivedTroops(pendingReceivedTroops); // Restore it
              setPendingReceivedTroops(null); // Clear the pending state
            }
          }}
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
              onClick={() => {
                setSelectedAssignment(null); // Close the current assignment modal
                if (pendingReceivedTroops) { // If we came from a received troops modal
                  setSelectedReceivedTroops(pendingReceivedTroops); // Restore it
                  setPendingReceivedTroops(null); // Clear the pending state
                }
              }} 
              className="bg-red-600 text-white rounded-lg py-2 w-full hover:bg-red-700"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {selectedReceivedPower && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedReceivedPower(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              Total Troops for {selectedReceivedPower.playerName} (Total: {selectedReceivedPower.totalCastleTroops} troops,
              Power: {selectedReceivedPower.totalCastlePower.toFixed(2)})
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
                  {(() => {
                    const totalTroops = JSON.parse(JSON.stringify(selectedReceivedPower.castleTroops));
                    selectedReceivedPower.receivedAssignments.forEach((a) => {
                      ["infantry", "cavalry", "archer"].forEach((type) => {
                        for (let tier = 1; tier <= 10; tier++) {
                          totalTroops[type][tier] += a.troopsSentByType[type][tier] || 0;
                        }
                      });
                    });
                    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((tier) => (
                      <tr key={tier} className="border-t">
                        <td className="p-2">{toRomanNumeral(tier)}</td>
                        <td className="p-2">{totalTroops.infantry[tier]}</td>
                        <td className="p-2">{totalTroops.cavalry[tier]}</td>
                        <td className="p-2">{totalTroops.archer[tier]}</td>
                      </tr>
                    ));
                  })()}
                  <tr className="border-t font-semibold">
                    <td className="p-2">Total</td>
                    <td className="p-2">
                      {calculateTroopsByType(aggregateReceivedTroops(selectedReceivedPower.receivedAssignments)).infantry +
                        selectedReceivedPower.castleTroops.infantry[1]}
                    </td>
                    <td className="p-2">
                      {calculateTroopsByType(aggregateReceivedTroops(selectedReceivedPower.receivedAssignments)).cavalry +
                        selectedReceivedPower.castleTroops.cavalry[1]}
                    </td>
                    <td className="p-2">
                      {calculateTroopsByType(aggregateReceivedTroops(selectedReceivedPower.receivedAssignments)).archer +
                        selectedReceivedPower.castleTroops.archer[1]}
                    </td>
                  </tr>
                </tbody>
              </table>
            </TableWrap>
            <button onClick={() => setSelectedReceivedPower(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}

      {selectedCastleTroops && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedCastleTroops(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >

            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              {selectedCastleTroops.playerName}'s Castle Troops (Total: {selectedCastleTroops.remainingTroops}, Power:{" "}
              {calculateTroopPower(selectedCastleTroops.castleTroops).toFixed(2)})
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
                      <td className="p-2">{selectedCastleTroops.castleTroops.infantry[tier]}</td>
                      <td className="p-2">{selectedCastleTroops.castleTroops.cavalry[tier]}</td>
                      <td className="p-2">{selectedCastleTroops.castleTroops.archer[tier]}</td>
                    </tr>
                  ))}
                  <tr className="border-t font-semibold">
                    <td className="p-2">Total</td>
                    <td className="p-2">{calculateTroopsByType(selectedCastleTroops.castleTroops).infantry}</td>
                    <td className="p-2">{calculateTroopsByType(selectedCastleTroops.castleTroops).cavalry}</td>
                    <td className="p-2">{calculateTroopsByType(selectedCastleTroops.castleTroops).archer}</td>
                  </tr>
                </tbody>
              </table>
            </TableWrap>
            <button onClick={() => setSelectedCastleTroops(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}


      {helpPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setHelpPopup(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Help: {helpPopup}</h3>
            <p className="text-sm sm:text-base text-gray-800 mb-2">
              {helpPopup === "troops" && "Instructions on how to check and manage your troops in the game."}
              {helpPopup === "marches" && "Learn how to initiate and track marches in the game."}
              {helpPopup === "reinforcementCapacity" &&
                "Details on setting and understanding reinforcement capacity."}
              {helpPopup === "marchCapacity" && "Guide to setting the maximum troops per march."}
              {helpPopup === "rallyCapacity" && "Information on managing rally capacity for troop gatherings."}
            </p>
            <button onClick={() => setHelpPopup(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}

      {message && <p className="text-center mt-2 text-sm sm:text-base">{message}</p>}
    </div>
  );
}
