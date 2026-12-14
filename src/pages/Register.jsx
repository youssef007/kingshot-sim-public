import { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc, setDoc, updateDoc, query, collection, where, getDocs } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useNavigate, Link } from "react-router-dom";

export default function Register() {
  console.log("Rendering Register component"); // Debug
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ingameName, setIngameName] = useState("");
  const [key, setKey] = useState("");
  const [allianceName, setAllianceName] = useState("");
  const [message, setMessage] = useState("");
  const [keyRole, setKeyRole] = useState(null);
  const navigate = useNavigate();

  // Check key role dynamically
  useEffect(() => {
    const checkKey = async () => {
      if (!key) {
        setKeyRole(null);
        return;
      }
      console.log("Checking key role:", key); // Debug
      const keyRef = doc(db, "chiefKeys", key);
      const keySnap = await getDoc(keyRef);
      if (keySnap.exists()) {
        setKeyRole(keySnap.data().role);
        console.log("Key role (chiefKeys):", keySnap.data().role, keySnap.data()); // Debug
      } else {
        const memberKeysQuery = query(collection(db, "memberKeys"), where("key", "==", key));
        const memberKeysSnap = await getDocs(memberKeysQuery);
        if (!memberKeysSnap.empty) {
          setKeyRole(memberKeysSnap.docs[0].data().role);
          console.log("Key role (memberKeys):", memberKeysSnap.docs[0].data().role, memberKeysSnap.docs[0].data()); // Debug
        } else {
          setKeyRole(null);
          console.log("Key not found"); // Debug
        }
      }
    };
    checkKey();
  }, [key]);

  const handleRegister = async (e) => {
    e.preventDefault();
    setMessage("");

    // Validate ingameName
    if (!ingameName) {
      setMessage("❌ In-game name is required");
      console.log("Missing ingameName"); // Debug
      return;
    }

    try {
      console.log("Starting registration with key:", key); // Debug
      let keyRef = doc(db, "chiefKeys", key);
      let keySnap = await getDoc(keyRef);
      let role = "";
      let allianceId = null;

      // Check key in chiefKeys or memberKeys
      if (!keySnap.exists()) {
        console.log("Key not found in chiefKeys, checking memberKeys"); // Debug
        const memberKeysQuery = query(collection(db, "memberKeys"), where("key", "==", key));
        const memberKeysSnap = await getDocs(memberKeysQuery);
        if (memberKeysSnap.empty) {
          setMessage("❌ Invalid Key");
          console.log("Invalid key: not found in memberKeys"); // Debug
          return;
        }
        const memberKeyDoc = memberKeysSnap.docs[0];
        keyRef = doc(db, "memberKeys", memberKeyDoc.id);
        keySnap = memberKeyDoc;
        role = keySnap.data().role;
        allianceId = keySnap.data().allianceId;
        console.log("Found in memberKeys:", { role, allianceId, keyData: keySnap.data() }); // Debug
      } else {
        role = keySnap.data().role;
        console.log("Found in chiefKeys:", { role, keyData: keySnap.data() }); // Debug
      }

      // Validate role
      if (!role || !["chief", "leader", "member"].includes(role)) {
        setMessage("❌ Invalid or missing role in key");
        console.log("Invalid role:", role); // Debug
        return;
      }

      if (keySnap.data().used) {
        setMessage("⚠️ This key is already used");
        console.log("Key already used"); // Debug
        return;
      }

      // For Chief, require allianceName
      if (role === "chief" && !allianceName) {
        setMessage("❌ Alliance name required for chief");
        console.log("Missing alliance name"); // Debug
        return;
      }

      // Register user
      console.log("Creating user with email:", email); // Debug
      const userCred = await createUserWithEmailAndPassword(auth, email, password);
      const userId = userCred.user.uid;
      console.log("User created:", userId); // Debug

      // Store user role and ingameName in users collection
      console.log("Creating user document:", { role, email, ingameName, allianceId: allianceId || userId }); // Debug
      await setDoc(doc(db, "users", userId), {
        role,
        email,
        ingameName,
        allianceId: allianceId || userId,
        createdAt: new Date(),
      });
      console.log("User profile created in users collection"); // Debug

      // Handle role-specific logic
      if (role === "chief") {
        console.log("Creating alliance for chief"); // Debug
        await setDoc(doc(db, "alliances", userId), {
          allianceName,
          chiefId: userId,
          createdAt: new Date(),
        });
        console.log("Alliance created"); // Debug
      } else if (role === "leader" || role === "member") {
        if (!allianceId) {
          setMessage("❌ No alliance associated with this key");
          console.log("Missing allianceId for leader/member"); // Debug
          return;
        }
        console.log("Validating alliance:", allianceId); // Debug
        const allianceRef = doc(db, "alliances", allianceId);
        const allianceSnap = await getDoc(allianceRef);
        if (!allianceSnap.exists()) {
          setMessage("❌ Alliance not found");
          console.log("Alliance not found:", allianceId); // Debug
          return;
        }
      }

      // Mark key as used
      console.log("Marking key as used"); // Debug
      await updateDoc(keyRef, { used: true, usedBy: userId });
      console.log("Key marked as used"); // Debug

      setMessage("✅ Registration successful!");
      // Redirect to appropriate dashboard
      if (role === "chief") {
        navigate("/chief-dashboard");
      } else if (role === "leader") {
        navigate("/leader-dashboard");
      } else {
        navigate("/member-dashboard");
      }
    } catch (error) {
      console.error("Registration error:", error.code, error.message); // Debug
      setMessage("Error: " + error.message);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      <form
        onSubmit={handleRegister}
        className="bg-white p-6 rounded-2xl shadow-md w-full max-w-md flex flex-col gap-3"
      >
        <h2 className="text-2xl font-bold text-center">Register</h2>

        {keyRole === "chief" && (
          <input
            type="text"
            placeholder="Alliance Name (Chief only)"
            value={allianceName}
            onChange={(e) => setAllianceName(e.target.value)}
            className="border p-2 rounded-lg"
          />
        )}

        <input
          type="text"
          placeholder="In-Game Name"
          value={ingameName}
          onChange={(e) => setIngameName(e.target.value)}
          className="border p-2 rounded-lg"
        />

        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="border p-2 rounded-lg"
        />

        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border p-2 rounded-lg"
        />

        <input
          type="text"
          placeholder="Key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="border p-2 rounded-lg"
        />

        <button
          type="submit"
          className="bg-blue-600 text-white rounded-lg p-2 hover:bg-blue-700 transition"
        >
          Register
        </button>

        {message && <p className="text-center mt-2">{message}</p>}

        <p className="text-center mt-4">
          Already registered?{" "}
          <Link to="/login" className="text-blue-600 hover:underline">
            Go to Login
          </Link>
        </p>
      </form>
    </div>
  );
}