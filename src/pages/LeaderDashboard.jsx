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
  serverTimestamp,
  deleteDoc,
} from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import {
  signOut,
  onAuthStateChanged,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "firebase/auth";
import { v4 as uuidv4 } from "uuid";


import HelpButton from "../components/HelpButton";


// Troop power values
const TROOP_POWER = {
  infantry: { 1: 12, 2: 16, 3: 24, 4: 36, 5: 52, 6: 80, 7: 112, 8: 152, 9: 200, 10: 260 },
  archer:   { 1: 10, 2: 14, 3: 22, 4: 35, 5: 50, 6: 78, 7: 109, 8: 148, 9: 195, 10: 253 },
  cavalry:  { 1: 11, 2: 15, 3: 23, 4: 35, 5: 51, 6: 79, 7: 111, 8: 151, 9: 197, 10: 255 },
};

// Helpers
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
    if (utc) return `${day} ${month}. ${year} ${hours}:${minutes} UTC`;
    const timeZone = date.toLocaleString("en-US", { timeZoneName: "short" }).split(" ").pop();
    return `${day} ${month}. ${year} ${hours}:${minutes} ${timeZone}`;
  } catch {
    return "Invalid date";
  }
};

const getMinDateTime = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const parseTroops = (troopsStr) => {
  const troops = { infantry: {}, cavalry: {}, archer: {} };
  for (let t = 1; t <= 10; t++) {
    troops.infantry[t] = 0; troops.cavalry[t] = 0; troops.archer[t] = 0;
  }
  if (typeof troopsStr === "string" && troopsStr.trim()) {
    troopsStr.split(",").forEach((entry) => {
      const [type, tierStr, countStr] = entry.split(":");
      const tier = parseInt(tierStr, 10);
      const count = parseInt(countStr, 10);
      if (["infantry", "cavalry", "archer"].includes(type) && tier >= 1 && tier <= 10 && !isNaN(count) && count >= 0) {
        troops[type][tier] = count;
      }
    });
  }
  return troops;
};

const calculateTotalTroops = (troopsData) =>
  ["infantry", "cavalry", "archer"].reduce(
    (tot, type) => tot + Object.values(troopsData[type]).reduce((s, c) => s + (Number(c) || 0), 0),
    0
  );

const calculateTroopsByType = (troopsData) => ({
  infantry: Object.values(troopsData.infantry).reduce((s, c) => s + (Number(c) || 0), 0),
  cavalry:  Object.values(troopsData.cavalry).reduce((s, c) => s + (Number(c) || 0), 0),
  archer:   Object.values(troopsData.archer).reduce((s, c) => s + (Number(c) || 0), 0),
});

const calculateTroopPower = (troopsData) => {
  let totalPower = 0;
  ["infantry", "cavalry", "archer"].forEach((type) => {
    for (let tier = 1; tier <= 10; tier++) {
      const count = Number(troopsData[type][tier]) || 0;
      const power = TROOP_POWER[type][tier] || 0;
      totalPower += count * power;
    }
  });
  return totalPower;
};

const aggregateReceivedTroops = (assignments) => {
  const totalTroops = { infantry: {}, cavalry: {}, archer: {} };
  for (let t = 1; t <= 10; t++) {
    totalTroops.infantry[t] = 0; totalTroops.cavalry[t] = 0; totalTroops.archer[t] = 0;
  }
  assignments.forEach((a) => {
    ["infantry", "cavalry", "archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        totalTroops[type][tier] += a.troopsSentByType[type][tier] || 0;
      }
    });
  });
  return totalTroops;
};

// -------- Troops Tab (memoized) ----------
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
}) {
  const [editTroops, setEditTroops] = useState(initialTroopsData);
  const [editMarches, setEditMarches] = useState(initialMarches);
  const [editReinfCap, setEditReinfCap] = useState(initialReinforcementCapacity);
  const [editMarchCap, setEditMarchCap] = useState(initialMarchCapacity);
  const [editRallyCap, setEditRallyCap] = useState(initialRallyCapacity);

  useEffect(() => setEditTroops(initialTroopsData), [initialTroopsData]);
  useEffect(() => setEditMarches(initialMarches), [initialMarches]);
  useEffect(() => setEditReinfCap(initialReinforcementCapacity), [initialReinforcementCapacity]);
  useEffect(() => setEditMarchCap(initialMarchCapacity), [initialMarchCapacity]);
  useEffect(() => setEditRallyCap(initialRallyCapacity), [initialRallyCapacity]);

  const inputRefs = useRef({});

  const handleCellChange = (type, tier, rawVal) => {
    const parsed = parseInt(rawVal, 10);
    setEditTroops((prev) => ({
      ...prev,
      [type]: { ...prev[type], [tier]: isNaN(parsed) || parsed < 0 ? 0 : parsed },
    }));
  };

  const handleResetTroops = () => {
    const zero = {
      infantry: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, 0])),
      cavalry:  Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, 0])),
      archer:   Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, 0])),
    };
    setEditTroops(zero);
    setMessage("✅ Troops reset locally (not yet saved).");
  };

  return (
    <div className="w-full space-y-6">
      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveTroops(editTroops);
          }}
        >
          <h3 className="text-lg sm:text-xl font-semibold mb-3 flex items-center">
            Manage Troops (Total: {calculateTotalTroops(editTroops)} troops, Power: {calculateTroopPower(editTroops)})
            <HelpButton
              title="How to view your troops in-game"
              steps={[
                { img: "/help/step1_profile.jpg", caption: "Tap your profile picture (top left corner)." },
                { img: "/help/step2_squad.jpg", caption: "Tap the Squad button to open troop menu." },
                { img: "/help/step3_troops.jpg", caption: "Here you can view your troops by tier and type." },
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
                    <tr key={tier} className="border-t">
                      <td className="p-2">{toRomanNumeral(tier)}</td>
                      {["infantry","cavalry","archer"].map((type) => {
                        const key = `${type}-${tier}`;
                        if (!inputRefs.current[key]) inputRefs.current[key] = React.createRef();
                        return (
                          <td key={key} className="p-2">
                            <input
                              ref={inputRefs.current[key]}
                              type="number"
                              inputMode="numeric"
                              min="0"
                              className="border p-2 rounded-lg w-full"
                              value={editTroops[type][tier] ?? 0}
                              onChange={(e) => handleCellChange(type, tier, e.target.value)}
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
            <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition w-full">
              Save Troops
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white text-gray-900 p-4 sm:p-6 rounded-2xl shadow-md w-full">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveUserData({
              marches: editMarches,
              reinforcementCapacity: editReinfCap,
              marchCapacity: editMarchCap,
              rallyCapacity: editRallyCap,
            });
          }}
          className="flex flex-col gap-3"
        >
          <h3 className="text-lg sm:text-xl font-semibold">Update Marches and Capacities</h3>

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
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editMarches}
              onChange={(e) => setEditMarches(Math.max(0, parseInt(e.target.value,10) || 0))}
            />
          </div>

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
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editReinfCap}
              onChange={(e) => setEditReinfCap(Math.max(0, parseInt(e.target.value,10) || 0))}
            />
          </div>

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
              type="number"
              inputMode="numeric"
              min="0"
              className="border p-2 rounded-lg w-full"
              value={editMarchCap}
              onChange={(e) => setEditMarchCap(Math.max(0, parseInt(e.target.value,10) || 0))}
            />
          </div>
          <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition">
            Update
          </button>
        </form>
      </div>
    </div>
  );
});

// -------------- Leader Dashboard --------------
export default function LeaderDashboard() {
  const [message, setMessage] = useState("");
  const [alliance, setAlliance] = useState(null);
  const [membersCount, setMembersCount] = useState(1);

  const [marches, setMarches] = useState(0);
  const [reinforcementCapacity, setReinforcementCapacity] = useState(0);
  const [marchCapacity, setMarchCapacity] = useState(0);
  const [rallyCapacity, setRallyCapacity] = useState(0);

  const [troopsData, setTroopsData] = useState({
    infantry: { 1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0,10:0 },
    archer:   { 1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0,10:0 },
    cavalry:  { 1:0,2:0,3:0,4:0,5:0,6:0,7:0,8:0,9:0,10:0 },
  });

  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [ingameName, setIngameName] = useState("");
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [newName, setNewName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [eventDate, setEventDate] = useState("");
  const [eventParticipation, setEventParticipation] = useState(false);

  const [members, setMembers] = useState([]);
  const [reinforcementAssignments, setReinforcementAssignments] = useState({ assignments: [], unassigned: [], evenlySpitMarches: [] });

  const [selectedMemberTroops, setSelectedMemberTroops] = useState(null);
  const [selectedMember, setSelectedMember] = useState(null);
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [selectedTroopPopup, setSelectedTroopPopup] = useState(null);
  const [selectedReceivedTroops, setSelectedReceivedTroops] = useState(null);
  const [selectedReceivedPower, setSelectedReceivedPower] = useState(null);

  const [helpPopup, setHelpPopup] = useState(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [activeTab, setActiveTab] = useState("home");
  const [loading, setLoading] = useState(true);
  const [allianceId, setAllianceId] = useState(null);

  const [showEqualizeHelp, setShowEqualizeHelp] = useState(false);
  const [showEqualizeWarning, setShowEqualizeWarning] = useState(false);
  const [warningAssignment, setWarningAssignment] = useState(null);
  const [pendingReceivedTroops, setPendingReceivedTroops] = useState(null);

  const [keys, setKeys] = useState([]);
  const [keyCount, setKeyCount] = useState(1);
  const [role, setRole] = useState("member");

  // Hero-buff reminder
  const [hideHeroBuffNotice, setHideHeroBuffNotice] = useState(false);

  // Reset hero notice when switching to Reinforcements tab
  useEffect(() => {
    if (activeTab === 'reinforcements') {
      setHideHeroBuffNotice(false);
    }
  }, [activeTab]);


  // Computed flags for strict all marches evenly split
  const usedAllMarches = useMemo(() => {
    const assigns = reinforcementAssignments?.assignments;
    const mySends = assigns ? assigns.filter(a => a.senderId === auth.currentUser?.uid) : [];
    const me = members.find(m => m.userId === auth.currentUser?.uid);
    const plannedMarches = Number(me?.marches) || 0;
    return plannedMarches > 0 && mySends.length === plannedMarches;
  }, [reinforcementAssignments?.assignments, members, auth.currentUser?.uid]);

  const areAllWithin10 = useMemo(() => {
    const assigns = reinforcementAssignments?.assignments;
    const mySends = assigns ? assigns.filter(a => a.senderId === auth.currentUser?.uid) : [];
    
    if (mySends.length <= 1) return false;
    
    const amounts = mySends.map(m => Number(m.troopsSent) || 0);
    for (let i = 0; i < amounts.length; i++) {
      for (let j = i + 1; j < amounts.length; j++) {
        if (Math.abs(amounts[i] - amounts[j]) > 10) return false;
      }
    }
    return true;
  }, [reinforcementAssignments?.assignments, auth.currentUser?.uid]);



  const navigate = useNavigate();

  // Prefill Edit Profile input when opened
  useEffect(() => {
    if (showEditProfile) {
      setNewName(ingameName || "");
      setCurrentPassword("");
      setNewPassword("");
    }
  }, [showEditProfile, ingameName]);

  // Fetch user + alliance
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setMessage("❌ Please log in");
        setLoading(false);
        navigate("/login");
        return;
      }
  
      try {
        // 1. load the logged-in user's doc
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);
  
        if (!userSnap.exists() || userSnap.data().role !== "leader") {
          setMessage("❌ Unauthorized: Not a leader");
          setLoading(false);
          navigate("/login");
          return;
        }
  
        const u = userSnap.data();
  
        // pull allianceId from the user doc
        const allianceId = u.allianceId;
        setAllianceId(allianceId);
        if (!allianceId) {
          // leader has no allianceId? treat as not registered in an alliance
          setMessage("❌ No alliance found");
          setLoading(false);
          navigate("/register");
          return;
        }
  
        // sync leader's own stats into state
        setMarches(u.marches || 0);
        setReinforcementCapacity(u.reinforcementCapacity || 0);
        setMarchCapacity(u.marchCapacity || 0);
        setRallyCapacity(u.rallyCapacity || 0);
        setIngameName(u.ingameName || "");
        setX(u.x || 0);
        setY(u.y || 0);
        setEventParticipation(u.eventParticipation || false);
        setTroopsData(parseTroops(u.troopsData));
  
        // 2. fetch alliance using allianceId (NOT user.uid)
        const allianceRef = doc(db, "alliances", allianceId);
        const allianceSnap = await getDoc(allianceRef);
  
        if (!allianceSnap.exists()) {
          setMessage("❌ No alliance found");
          setLoading(false);
          navigate("/register");
          return;
        }
  
        const allianceData = allianceSnap.data();
        setAlliance(allianceData);
        setEventDate(allianceData.eventDate || "");

        let chiefCoords = { x: 0, y: 0 };
        try {
          const chiefRef = doc(db, "users", allianceId);
          const chiefSnap = await getDoc(chiefRef);
          if (chiefSnap.exists()) {
            const cd = chiefSnap.data();
            chiefCoords = { x: cd.x || 0, y: cd.y || 0 };
          }
        } catch (e) {
          console.warn("Could not load chief coords:", e);
        }
        setAlliance(prev => ({ ...prev, chiefCoords }));
  
        // 3. build member list
        // step A: always include the current leader
        const membersData = [
          {
            userId: user.uid,
            ingameName: u.ingameName || "N/A",
            role: u.role || "leader",
            x: u.x || 0,
            y: u.y || 0,
            eventParticipation: u.eventParticipation || false,
            troopsData: u.troopsData || "",
            marches: u.marches || 0,
            marchCapacity: u.marchCapacity || 0,
            reinforcementCapacity: u.reinforcementCapacity || 0,
            rallyCapacity: u.rallyCapacity || 0,
          },
        ];
  
        // step B: fetch memberKeys for THIS alliance
        // 3.5 Fetch keys for this alliance
        const keysQueryRef = query(
          collection(db, "memberKeys"),
          where("allianceId", "==", allianceId)
        );
        const keysSnap = await getDocs(keysQueryRef);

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

  
        // count how many keys are marked used (members) + leader
        const usedKeysQueryRef = query(
          collection(db, "memberKeys"),
          where("allianceId", "==", allianceId),
          where("used", "==", true)
        );
        const usedKeysSnap = await getDocs(usedKeysQueryRef);
        setMembersCount(usedKeysSnap.size + 1);
  
        // step C: for each used key, pull that user's profile
        for (const kdoc of keysSnap.docs) {
          const kdata = kdoc.data();
          if (!kdata.usedBy || kdata.usedBy === user.uid) continue; // ✅ skip leader themselves
        
          const mRef = doc(db, "users", kdata.usedBy);
          const mSnap = await getDoc(mRef);
          if (mSnap.exists()) {
            const md = mSnap.data();
            membersData.push({
              userId: kdata.usedBy,
              ingameName: md.ingameName || "N/A",
              role: kdata.role,
              x: md.x || 0,
              y: md.y || 0,
              eventParticipation: md.eventParticipation || false,
              troopsData: md.troopsData || "",
              marches: md.marches || 0,
              marchCapacity: md.marchCapacity || 0,
              reinforcementCapacity: md.reinforcementCapacity || 0,
              rallyCapacity: md.rallyCapacity || 0,
            });
          }
        }

        // step D: include the chief (the alliance owner)
        try {
          const chiefRef = doc(db, "users", allianceId); // allianceId === chiefUid
          const chiefSnap = await getDoc(chiefRef);
          if (chiefSnap.exists()) {
            const cd = chiefSnap.data();
            membersData.push({
              userId: allianceId,
              ingameName: cd.ingameName || "Chief",
              role: cd.role || "chief",
              x: cd.x || 0,
              y: cd.y || 0,
              eventParticipation: cd.eventParticipation || false,
              troopsData: cd.troopsData || "",
              marches: cd.marches || 0,
              marchCapacity: cd.marchCapacity || 0,
              reinforcementCapacity: cd.reinforcementCapacity || 0,
              rallyCapacity: cd.rallyCapacity || 0,
            });
          }
        } catch (e) {
          console.warn("Could not load chief:", e);
        }

        const uniqueMembers = Object.values(
          membersData.reduce((acc, m) => {
            acc[m.userId] = m;
            return acc;
          }, {})
        );
        setMembers(uniqueMembers);
  
        // 4. load reinforcement assignments from this same allianceId
        const asgRef = doc(
          db,
          `alliances/${allianceId}/reinforcementAssignments`,
          "current"
        );
        const asgSnap = await getDoc(asgRef);
        if (asgSnap.exists()) {
          setReinforcementAssignments(asgSnap.data());
        }
  
        setLoading(false);
      } catch (err) {
        console.error(err);
        setMessage("Error: " + err.message);
        setLoading(false);
      }
    });
  
    return () => unsub();
  }, [navigate]);
  

  // Actions
  const handleSaveCoordinates = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) return setMessage("❌ Not authorized");
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, { x: parseInt(x,10), y: parseInt(y,10), updatedAt: new Date() });
      setMessage("✅ Coordinates saved");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) return setMessage("❌ Not authorized");
    if (!currentPassword && newPassword) return setMessage("❌ Current password required to change password");
    try {
      const user = auth.currentUser;
      if (newPassword) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
      }
      if (newName && newName.trim() !== "") {
        const userRef = doc(db, "users", user.uid);
        await updateDoc(userRef, { ingameName: newName.trim() });
        setIngameName(newName.trim());
      }
      setShowEditProfile(false);
      setMessage("✅ Profile updated");
    } catch (error) {
      setMessage("Error: " + error.message);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate("/login");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleSaveTroopsDirect = async (newTroopsData) => {
    if (!auth.currentUser) return setMessage("❌ Not authorized");
    const troopsStr = [];
    ["infantry","cavalry","archer"].forEach((type) => {
      for (let tier = 1; tier <= 10; tier++) {
        const count = newTroopsData[type][tier];
        if (count > 0) troopsStr.push(`${type}:${tier}:${count}`);
      }
    });
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, { troopsData: troopsStr.join(","), updatedAt: new Date() });
      setTroopsData(newTroopsData);
      setMessage("✅ Troops saved successfully!");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleUpdateUserData = async ({ marches, reinforcementCapacity, marchCapacity, rallyCapacity }) => {
    if (!auth.currentUser) return setMessage("❌ Not authorized");
    if ([marches, reinforcementCapacity, marchCapacity, rallyCapacity].some((v) => v < 0)) {
      return setMessage("❌ Values cannot be negative");
    }
    try {
      const userRef = doc(db, "users", auth.currentUser.uid);
      await updateDoc(userRef, {
        marches: parseInt(marches,10),
        reinforcementCapacity: parseInt(reinforcementCapacity,10),
        marchCapacity: parseInt(marchCapacity,10),
        rallyCapacity: parseInt(rallyCapacity,10),
        updatedAt: new Date(),
      });
      setMarches(marches);
      setReinforcementCapacity(reinforcementCapacity);
      setMarchCapacity(marchCapacity);
      setRallyCapacity(rallyCapacity);
      setMessage("✅ User data updated successfully!");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  // Handle generating keys
  const handleGenerateKeys = async () => {
    setMessage("");
    if (!auth.currentUser) {
      setMessage("Not authorized");
      return;
    }
    if (!allianceId) {
      setMessage("Alliance ID not found. Please refresh or re-login.");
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
      setMessage(`${keyCount} key(s) generated: ${newKeys.join(", ")}`);

      // Refresh keys list
      const keysQuery = query(
        collection(db, "memberKeys"),
        where("allianceId", "==", allianceId)
      );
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
      setMessage(`Error: ${error.message}`);
    }
  };

  // Handle deleting key (with chief protection)
  const handleDeleteKey = async (keyId) => {
    try {
      // Find the key data to check if it's the chief's key
      const keyData = keys.find((k) => k.id === keyId);
      
      // Prevent deletion if this key belongs to the chief
      if (keyData && keyData.usedBy === allianceId) {
        setMessage("Cannot remove the chief's key!");
        return;
      }

      await deleteDoc(doc(db, "memberKeys", keyId));
      setKeys(keys.filter((k) => k.id !== keyId));
      setMessage("Key deleted");
    } catch (error) {
      console.error("Error deleting key:", error);
      setMessage(`Error: ${error.message}`);
    }
  };

  // Handle changing member role (promote/demote)
  const handleChangeMemberRole = async (userId, newRole, keyId) => {
    try {
      const batch = writeBatch(db);

      // 1. Update user role
      const userRef = doc(db, "users", userId);
      batch.update(userRef, { role: newRole });

      // 2. Update key role
      const keyRef = doc(db, "memberKeys", keyId);
      batch.update(keyRef, { role: newRole });

      await batch.commit();

      // Optimistic UI update
      setKeys((prev) =>
        prev.map((k) => (k.id === keyId ? { ...k, role: newRole } : k))
      );
      setMembers((prev) =>
        prev.map((m) => (m.userId === userId ? { ...m, role: newRole } : m))
      );

      setMessage(
        newRole === "leader" ? "Promoted to leader" : "Set to member."
      );
    } catch (error) {
      console.error("Error changing role:", error);
      setMessage(`Error: ${error.message}`);
    }
  };


  const handleToggleMemberParticipation = async (userId, currentParticipation) => {
    try {
      const userRef = doc(db, "users", userId);
      await updateDoc(userRef, { eventParticipation: !currentParticipation });
      setMembers((arr) => arr.map((m) => (m.userId === userId ? { ...m, eventParticipation: !currentParticipation } : m)));
      setMessage("✅ Participation updated");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleResetParticipations = async () => {
    try {
      const batch = writeBatch(db);
      members.forEach((m) => batch.update(doc(db, "users", m.userId), { eventParticipation: false }));
      await batch.commit();
      setMembers((arr) => arr.map((m) => ({ ...m, eventParticipation: false })));
      setMessage("✅ All participations reset");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleSetEventDate = async (e) => {
    e.preventDefault();
    setMessage("");
    if (!auth.currentUser) return setMessage("❌ Not authorized");
    const confirmReset = window.confirm("Do you want to reset participation for all members?");
    try {
      const allianceRef = doc(db, "alliances", auth.currentUser.uid);
      await updateDoc(allianceRef, { eventDate, updatedAt: new Date() });
      if (confirmReset) await handleResetParticipations();
      setMessage("✅ Event date set!");
    } catch (e) {
      setMessage("Error: " + e.message);
    }
  };

  const handleViewTroops = (member) => {
    setSelectedMemberTroops(parseTroops(member.troopsData));
    setSelectedMember(member);
  };

  // Handle running reinforcement simulation
  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setMessage("");
  
    const deepCloneTroops = (t) => JSON.parse(JSON.stringify(t));
  
    const shuffleInPlace = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
  
    // take N troops out of a composition, proportional + bias high power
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
  
      // base proportional
      let allocatedTotal = 0;
      for (const e of entries) {
        const share = Math.floor((e.avail / totalAvailable) * toSend);
        const give = Math.min(share, e.avail);
        e.allocated = give;
        allocatedTotal += give;
      }
  
      // leftover -> bias higher tier power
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
  
    // combine troops allocation into an existing assignment OR create a new one
    function mergeOrAddAssignment(assignments, payload) {
      const {
        senderId,
        senderName,
        receiverId,
        receiverName,
        troopsSent,
        troopsSentByType,
        powerSent,
        distance,
      } = payload;
  
      const existing = assignments.find(
        (a) => a.senderId === senderId && a.receiverId === receiverId
      );
  
      if (existing) {
        // merge
        existing.troopsSent += troopsSent;
        existing.powerSent += powerSent;
        ["infantry", "cavalry", "archer"].forEach((type) => {
          for (let tier = 1; tier <= 10; tier++) {
            existing.troopsSentByType[type][tier] =
              (existing.troopsSentByType[type][tier] || 0) +
              (troopsSentByType[type][tier] || 0);
          }
        });
        // keep min distance just for reference (or overwrite, doesn't matter much)
        existing.distance = Math.min(existing.distance, distance || existing.distance || 0);
        return existing;
      } else {
        // push brand new
        assignments.push({
          senderId,
          senderName,
          receiverId,
          receiverName,
          troopsSent,
          troopsSentByType,
          powerSent,
          distance,
        });
        return assignments[assignments.length - 1];
      }
    }
  
    const computeReinforcedPower = (assignments, playerIds) => {
      const power = new Map(playerIds.map((id) => [id, 0]));
      for (const a of assignments) {
        power.set(
          a.receiverId,
          (power.get(a.receiverId) || 0) + a.powerSent
        );
      }
      return power;
    };
  
    const stdDev = (arr) => {
      if (arr.length === 0) return 0;
      const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
      const varr =
        arr.reduce((s, x) => s + (x - mean) * (x - mean), 0) / arr.length;
      return Math.sqrt(varr);
    };
  
    try {
      // only participants
      const participatingMembers = members.filter((m) => m.eventParticipation);
      if (participatingMembers.length < 2) {
        setMessage("❌ At least two participating members required");
        setIsSimulating(false);
        return;
      }
  
      // static snapshot of player stats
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
      const totalSupply = basePlayers.reduce((s, p) => s + p.totalTroops, 0);
      const totalReceiveCap = basePlayers.reduce(
        (s, p) => s + p.reinforcementCapacity,
        0
      );
      const globalCapacitySufficient = totalSupply <= totalReceiveCap;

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
      
        // ---- Phase 1: Even distribution across marches ----
        for (const sender of players) {
          if (sender.remainingTroops === 0) continue;
      
          const potentialReceivers = players.filter(
            (p) => p.id !== sender.id && receivers[p.id].remainingCapacity > 0
          );
          if (potentialReceivers.length === 0) continue;
      
          const maxPossibleMarches = Math.min(
            sender.marchesRemaining,
            potentialReceivers.length
          );
          if (maxPossibleMarches === 0) continue;
      
          const troopsPerMarch = Math.floor(sender.remainingTroops / maxPossibleMarches);
      
          potentialReceivers.sort(
            (a, b) => receivers[a.id].receivedPower - receivers[b.id].receivedPower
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
      
            if (troopsToSend === 0) continue;
      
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
      
        // ---- Phase 2: Cleanup - drain any remaining troops with power balancing ----
        let safety = 0;
        while (safety < 10000) {
          const sender = players
            .filter((s) => s.remainingTroops > 0 && s.marchesRemaining > 0)
            .sort((a, b) => b.remainingTroops - a.remainingTroops)[0];
          if (!sender) break;
      
          const receiverPowers = allIds
            .map((id) => ({
              id,
              power: receivers[id].receivedPower,
              capacity: receivers[id].remainingCapacity,
            }))
            .filter(
              (r) => r.id !== sender.id && r.capacity > 0 && !sender.sentTo.has(r.id)
            )
            .sort((a, b) => a.power - b.power);
      
          if (receiverPowers.length === 0) {
            sender.marchesRemaining = 0;
            continue;
          }
      
          const targetReceiver = receiverPowers[0];
          const r = players.find((p) => p.id === targetReceiver.id);
      
          const maxTroops = Math.min(
            sender.remainingTroops,
            sender.marchCapacity,
            receivers[r.id].remainingCapacity
          );
      
          if (maxTroops === 0) {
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
      
        // ---- Metrics ----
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
      
  
      // run multiple tries with randomness (shuffle order implicitly in pick logic)
      const N_TRIES = 30;
      let best = null;
      for (let i = 0; i < N_TRIES; i++) {
        shuffleInPlace(basePlayers); // shuffle influences sender order indirectly
        const r = buildOneTry();
        if (
          !best ||
          r.totalUnassigned < best.totalUnassigned ||
          (r.totalUnassigned === best.totalUnassigned &&
            (r.scoreStd < best.scoreStd - 1e-6 ||
              (Math.abs(r.scoreStd - best.scoreStd) < 1e-6 &&
                r.gap < best.gap)))
        ) {
          best = r;
        }
      }
  
      // save best to Firestore
      const assignmentsRef = doc(
        db,
        `alliances/${allianceId}/reinforcementAssignments`,
        "current"
      );
      await setDoc(assignmentsRef, {
        assignments: best.assignments,
        finalUnassigned: best.finalUnassigned,
        evenlySpitMarches: [], // ADD THIS LINE
        totalUnassignedTroops: best.totalUnassigned,
        tries: N_TRIES,
        scoreStd: best.scoreStd,
        gap: best.gap,
        timestamp: serverTimestamp(),
      });
  
      setReinforcementAssignments({
        assignments: best.assignments,
        unassigned: best.finalUnassigned,
        evenlySpitMarches: [], // ADD THIS LINE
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

  const calculateTroopStatus = () => {
    return members
      .filter((m) => m.eventParticipation)
      .map((m) => {
        const totalTroops = calculateTotalTroops(parseTroops(m.troopsData));
        const sent = reinforcementAssignments ? reinforcementAssignments.assignments.filter((a) => a.senderId === m.userId) : [];
        const rec  = reinforcementAssignments ? reinforcementAssignments.assignments.filter((a) => a.receiverId === m.userId) : [];

        const troopsSent = sent.reduce((s, a) => s + a.troopsSent, 0);
        const troopsReceived = rec.reduce((s, a) => s + a.troopsSent, 0);
        const receivedPower  = rec.reduce((s, a) => s + a.powerSent, 0);

        const castleTroops = JSON.parse(JSON.stringify(parseTroops(m.troopsData)));
        sent.forEach((a) => {
          ["infantry","cavalry","archer"].forEach((type) => {
            for (let t = 1; t <= 10; t++) {
              castleTroops[type][t] -= a.troopsSentByType[type][t] || 0;
            }
          });
        });

        const remainingTroops = totalTroops - troopsSent;
        const remainingPower = calculateTroopPower(castleTroops);
        const totalCastleTroops = remainingTroops + troopsReceived;
        const totalCastlePower = remainingPower + receivedPower;

        return {
          userId: m.userId,
          playerName: m.ingameName,
          remainingTroops,
          totalTroops,
          receivedTroops: troopsReceived,
          reinforcementCapacity: m.reinforcementCapacity || 0,
          receivedPower,
          totalCastlePower,
          totalCastleTroops,
          receivedAssignments: rec,
          castleTroops,
          sentAssignments: sent,
        };
      });
  };

  // UI atoms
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

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 flex flex-col items-center p-3 sm:p-4 w-full max-w-screen-sm sm:max-w-2xl mx-auto">
      <h2 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-center">Leader Dashboard</h2>

      {/* Tabs (like Chief, but WITHOUT Keys) */}
      <div className="w-full overflow-x-auto mb-4 sm:mb-6">
        <div className="flex gap-2 sm:gap-3 whitespace-nowrap">
          {[
            ["home", "Home"],
            ["keys", "Keys"],
            ["troops", "Troops"],
            ["event", "Event Overview"],
            ["reinforcements", "Reinforcements"],
            ["tips", "Tips"],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 rounded-lg text-sm sm:text-base ${activeTab === id ? "bg-blue-600 text-white" : "bg-gray-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Home */}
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
            <p className="text-sm sm:text-base text-gray-800">Coordinates: ({x}, {y})</p>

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

            <form onSubmit={handleSaveCoordinates} className="flex flex-col gap-2 sm:gap-3 mt-2">
              <input
                type="number"
                inputMode="numeric"
                placeholder="X Coordinate"
                value={x}
                onChange={(e) => setX(parseInt(e.target.value || "0", 10))}
                className="border p-2 rounded-lg"
              />
              <input
                type="number"
                inputMode="numeric"
                placeholder="Y Coordinate"
                value={y}
                onChange={(e) => setY(parseInt(e.target.value || "0", 10))}
                className="border p-2 rounded-lg"
              />
              <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition">
                Save Coordinates
              </button>
            </form>

            <div className="flex gap-3 mt-4">
              <button
                onClick={() => setShowEditProfile((s) => !s)}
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
              <form onSubmit={handleUpdateProfile} className="flex flex-col gap-2 sm:gap-3 mt-4">
                <div>
                  <label className="block text-sm font-medium">New Name</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="border p-2 rounded-lg w-full"
                    placeholder="Enter new name"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium">Current Password (required for password change)</label>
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
                <button type="submit" className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition">
                  Save Profile
                </button>
              </form>
            )}
          </Card>
        </div>
      )}

      {/* Keys Tab */}
      {activeTab === "keys" && (
        <div className="w-full space-y-6">
          {/* Generate Keys Card */}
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
                type="number"
                inputMode="numeric"
                placeholder="Number of Keys"
                value={keyCount}
                min={1}
                onChange={(e) =>
                  setKeyCount(Math.max(1, parseInt(e.target.value, 10) || 1))
                }
                className="border p-2 rounded-lg"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="border p-2 rounded-lg"
              >
                <option value="leader">Leader</option>
                <option value="member">Member</option>
              </select>
              <button
                type="submit"
                className="bg-blue-600 text-white rounded-lg py-2 hover:bg-blue-700 transition"
              >
                Generate
              </button>
            </form>
          </Card>

          {/* Existing Keys Card */}
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">
              Existing Keys
            </h3>
            {keys.length === 0 ? (
              <p className="text-sm sm:text-base text-gray-800">
                No keys generated yet.
              </p>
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
                          {/* Remove button - protected for chief */}
                          <button
                            onClick={() => handleDeleteKey(keyItem.id)}
                            disabled={keyItem.usedBy === allianceId}
                            className={`rounded-lg px-2 py-1 transition ${
                              keyItem.usedBy === allianceId
                                ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                                : "bg-red-600 text-white hover:bg-red-700"
                            }`}
                          >
                            Remove
                          </button>

                          {/* Promote/Demote for used keys only */}
                          {keyItem.used && keyItem.usedBy && (
                            <>
                              {keyItem.role === "leader" ? (
                                <button
                                  onClick={() =>
                                    handleChangeMemberRole(
                                      keyItem.usedBy,
                                      "member",
                                      keyItem.id
                                    )
                                  }
                                  className="bg-orange-600 text-white rounded-lg px-2 py-1 hover:bg-orange-700 transition"
                                >
                                  Make Member
                                </button>
                              ) : (
                                <button
                                  onClick={() =>
                                    handleChangeMemberRole(
                                      keyItem.usedBy,
                                      "leader",
                                      keyItem.id
                                    )
                                  }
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


      {/* Troops */}
      {activeTab === "troops" && (
        <TroopsTab
          initialTroopsData={troopsData}
          initialMarches={marches}
          initialReinforcementCapacity={reinforcementCapacity}
          initialMarchCapacity={marchCapacity}
          initialRallyCapacity={rallyCapacity}
          setHelpPopup={setHelpPopup}
          setMessage={setMessage}
          onSaveTroops={handleSaveTroopsDirect}
          onSaveUserData={handleUpdateUserData}
        />
      )}

      {/* Event Overview */}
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
                    {[...members]
                      .sort((a, b) => {
                        // Chief first
                        if (a.userId === allianceId) return -1;
                        if (b.userId === allianceId) return 1;
                        // Then current leader (you)
                        if (a.userId === auth.currentUser.uid) return -1;
                        if (b.userId === auth.currentUser.uid) return 1;
                        // Otherwise keep natural order
                        return (a.ingameName || "").localeCompare(b.ingameName || "");
                      })
                      .map((m) => {
                        const leaderX = alliance?.chiefCoords?.x ?? 0;
                        const leaderY = alliance?.chiefCoords?.y ?? 0;
                        const distance = Math.hypot(m.x - leaderX, m.y - leaderY);
                        const isFar = distance > 30;
                        return (
                          <tr key={m.userId} className="border-t">
                            <td className="p-2 font-semibold">
                              {m.ingameName}

                            </td>
                            <td className="p-2">
                              {m.role?.charAt(0).toUpperCase() + m.role?.slice(1)}
                            </td>
                            <td className="p-2">{m.eventParticipation ? "Yes" : "No"}</td>
                            <td className="p-2">
                              {distance.toFixed(2)} km{" "}
                              {isFar && <span className="ml-2 text-yellow-600">⚠️</span>}
                            </td>
                            <td className="p-2 flex flex-wrap gap-2">
                              <button
                                onClick={() =>
                                  handleToggleMemberParticipation(
                                    m.userId,
                                    m.eventParticipation
                                  )
                                }
                                className={`rounded-lg px-2 py-1 transition ${
                                  m.eventParticipation
                                    ? "bg-yellow-600 text-white hover:bg-yellow-700"
                                    : "bg-green-600 text-white hover:bg-green-700"
                                }`}
                              >
                                {m.eventParticipation ? "Remove" : "Participate"}
                              </button>
                              <button
                                onClick={() => handleViewTroops(m)}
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
              isSimulating || members.filter((m) => m.eventParticipation).length < 2 ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            {isSimulating ? "Running..." : "Run Reinforcement Simulation"}
          </button>
        </div>
      )}

      {/* Reinforcements */}
      {activeTab === "reinforcements" && (
        <div className="w-full">
          <Card>
            <h3 className="text-lg sm:text-xl font-semibold mb-3">🛡️ Personal Reinforcements Summary</h3>

            {/* Send */}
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
                      .map((a, idx) => (
                        <tr key={idx} className="border-t">
                          <td className="p-2 font-semibold">{a.receiverName}</td>
                          <td className="p-2 cursor-pointer text-green-700 hover:underline"
                            onClick={() => {
                              if (usedAllMarches && areAllWithin10) {
                                setWarningAssignment(a);
                                setShowEqualizeWarning(true);
                              } else {
                                setSelectedAssignment(a);
                              }
                            }}
                          >
                            Send <strong>{a.troopsSent}</strong> troops to <strong>{a.receiverName}</strong>
                          </td>

                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>

            {/* Receive */}
            <h4 className="text-base sm:text-lg font-medium mb-2 text-blue-700">➤ Troops You Will Receive</h4>
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              The following players will send reinforcements to you. <strong>Do not send troops to them</strong>.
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
                      .filter((a) => a.receiverId === auth.currentUser.uid)
                      .map((a, idx) => (
                        <tr key={idx} className="border-t">
                          <td className="p-2 font-semibold">{a.senderName}</td>
                          <td
                            className="p-2 cursor-pointer text-blue-600 hover:underline"
                            onClick={() => setSelectedAssignment(a)}
                          >
                            You will receive <strong>{a.troopsSent}</strong> troops from <strong>{a.senderName}</strong>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </TableWrap>

            {/* Overview */}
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
                        className={`p-2 ${status.receivedTroops > 0 ? "cursor-pointer text-blue-600 hover:underline" : ""}`}
                        onClick={() => status.receivedTroops > 0 && setSelectedReceivedTroops(status)}
                      >
                        {`${status.receivedTroops} / ${status.reinforcementCapacity}`}
                      </td>
                      <td
                        className={`p-2 ${status.receivedTroops > 0 ? "cursor-pointer text-blue-600 hover:underline" : ""}`}
                        onClick={() => status.receivedTroops > 0 && setSelectedReceivedPower(status)}
                      >
                        {status.receivedPower.toFixed(2)}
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

      {/* Modals */}
      {selectedMemberTroops && (
        <Modal>
          <h3 className="text-lg sm:text-xl font-semibold mb-2">
            {selectedMember.ingameName}'s Troops (Total: {calculateTotalTroops(selectedMemberTroops)} troops, Power:{" "}
            {calculateTroopPower(selectedMemberTroops)})
          </h3>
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
                {[1,2,3,4,5,6,7,8,9,10].map((tier) => (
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
          <button onClick={() => { setSelectedMemberTroops(null); setSelectedMember(null); }} className="bg-red-600 text-white rounded-lg py-2 w-full mt-2">
            Close
          </button>
        </Modal>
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
                setSelectedAssignment(null);
                if (pendingReceivedTroops) {
                  setSelectedReceivedTroops(pendingReceivedTroops);
                  setPendingReceivedTroops(null);
                }
              }} 
              className="bg-red-600 text-white rounded-lg py-2 w-full hover:bg-red-700"
            >
              Close
            </button>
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
              Total Troops for {selectedReceivedPower.playerName} (Total: {selectedReceivedPower.totalCastleTroops} troops, Power: {selectedReceivedPower.totalCastlePower.toFixed(2)})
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
                    const total = JSON.parse(JSON.stringify(selectedReceivedPower.castleTroops));
                    selectedReceivedPower.receivedAssignments.forEach((a) => {
                      ["infantry","cavalry","archer"].forEach((type) => {
                        for (let t = 1; t <= 10; t++) total[type][t] += a.troopsSentByType[type][t] || 0;
                      });
                    });
                    return [1,2,3,4,5,6,7,8,9,10].map((tier) => (
                      <tr key={tier} className="border-t">
                        <td className="p-2">{toRomanNumeral(tier)}</td>
                        <td className="p-2">{total.infantry[tier]}</td>
                        <td className="p-2">{total.cavalry[tier]}</td>
                        <td className="p-2">{total.archer[tier]}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </TableWrap>
            <button onClick={() => setSelectedReceivedPower(null)} className="bg-red-600 text-white rounded-lg py-2 w-full">
              Close
            </button>
          </div>
        </div>
      )}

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

      {helpPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setHelpPopup(null)}
        >
          <div
            className="bg-white rounded-lg p-4 sm:p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-semibold mb-3">Help: {helpPopup}</h3>
            <p className="text-sm sm:text-base text-gray-800 mb-2">
              {helpPopup === "troops" && "Instructions on how to check and manage your troops in the game."}
              {helpPopup === "marches" && "Learn how to initiate and track marches in the game."}
              {helpPopup === "reinforcementCapacity" && "Details on setting and understanding reinforcement capacity."}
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
