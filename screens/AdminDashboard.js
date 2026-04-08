import React, { useState, useEffect, useRef } from 'react';
import {
    View, Text, ScrollView, TouchableOpacity,
    NativeModules, Image, Switch, SafeAreaView, TextInput, Alert,
    LayoutAnimation, UIManager, Platform, PanResponder, ActivityIndicator
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import Svg, { Line, Circle } from 'react-native-svg';
import tw from 'twrnc';

// 1. Import Firebase Auth and Database
import { auth, db } from '../firebaseConfig';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ref, get } from 'firebase/database';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

const { KioskModule } = NativeModules;

// Pre-defined BG Presets (Updated to fit dark theme)
const BG_PRESETS = [
    { id: 'default', name: 'Dark System', color: '#0F172A' },
    { id: 'slate', name: 'Slate Gray', color: '#1E293B' },
    { id: 'zinc', name: 'Zinc Dark', color: '#18181B' },
];

const GRID_SIZE = 3;
const DOT_SPACING = 70;
const CONTAINER_SIZE = 240;
const OFFSET = (CONTAINER_SIZE - (GRID_SIZE - 1) * DOT_SPACING) / 2;

// Brand Colors
const COLORS = {
    primary: '#F58220', 
    dark: '#0F172A',    
    success: '#22C55E'
};

export default function AdminDashboard({ navigation, route }) {
    const [isAuthorized, setIsAuthorized] = useState(route?.params?.isAuth || false);
    const [isLoading, setIsLoading] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [expandedSection, setExpandedSection] = useState('DEVICE_DETAILS');

    const [shopName, setShopName] = useState('Loading...');
    const [phoneName, setPhoneName] = useState('CP - 01');
    const [espIp, setEspIp] = useState('192.168.1.104');
    const [apps, setApps] = useState([]);
    const [hiddenPackages, setHiddenPackages] = useState([]);
    const [selectedBg, setSelectedBg] = useState('default');

    const [lockType, setLockType] = useState('PIN');
    const [lockPin, setLockPin] = useState('1234');

    const [lockPattern, setLockPattern] = useState([]);
    const [activeCoordinates, setActiveCoordinates] = useState({ x: -1, y: -1 });
    const patternRef = useRef([]);

    useEffect(() => {
        if (isAuthorized) fetchData();
    }, [isAuthorized]);

    const fetchData = async () => {
        const savedShopName = await AsyncStorage.getItem('@shop_name');

        if (!savedShopName || savedShopName === 'Zaki Phone Rental') {
            setIsAuthorized(false);
            return;
        }

        setShopName(savedShopName);

        const savedHidden = await AsyncStorage.getItem('@hidden_apps');
        const savedBg = await AsyncStorage.getItem('@selected_bg');
        const savedPhoneName = await AsyncStorage.getItem('@phone_name');
        const savedEspIp = await AsyncStorage.getItem('@esp_ip');
        const savedLockType = await AsyncStorage.getItem('@lock_type');
        const savedLockPin = await AsyncStorage.getItem('@lock_pin');
        const savedLockPattern = await AsyncStorage.getItem('@lock_pattern');

        if (savedHidden) setHiddenPackages(JSON.parse(savedHidden));
        if (savedBg) setSelectedBg(savedBg);
        if (savedPhoneName) setPhoneName(savedPhoneName);
        if (savedEspIp) setEspIp(savedEspIp);
        if (savedLockType) setLockType(savedLockType);
        if (savedLockPin) setLockPin(savedLockPin);

        if (savedLockPattern) {
            const parsed = savedLockPattern.split('').map(Number);
            setLockPattern(parsed);
            patternRef.current = parsed;
        }

        if (KioskModule && KioskModule.getInstalledApps) {
            const res = await KioskModule.getInstalledApps();
            setApps(res.sort((a, b) => a.label.localeCompare(b.label)));
        }
    };

    const handleLogin = async () => {
        if (!email || !password) {
            Alert.alert("Missing Fields", "Please enter your Web Portal email and password.");
            return;
        }

        setIsLoading(true);
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
            const user = userCredential.user;

            const userRef = ref(db, `users/${user.uid}`);
            const snapshot = await get(userRef);

            if (snapshot.exists()) {
                const fetchedShopName = snapshot.val().shopName;
                setShopName(fetchedShopName);
                await AsyncStorage.setItem('@shop_name', fetchedShopName);
                setIsAuthorized(true);
            } else {
                Alert.alert("Setup Incomplete", "No Shop Name found. Please register your shop on the Web Portal first.");
                auth.signOut();
            }
        } catch (error) {
            Alert.alert("Login Failed", error.message);
        } finally {
            setIsLoading(false);
        }
    };

    const toggleSection = (section) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedSection(expandedSection === section ? null : section);
    };

    const saveDeviceDetails = async () => {
        await AsyncStorage.setItem('@phone_name', phoneName.trim());
        await AsyncStorage.setItem('@esp_ip', espIp.trim());
        Alert.alert("Saved", "Device details and ESP32 IP updated successfully.");
    };

    const toggleAppVisibility = async (pkg) => {
        let newList = hiddenPackages.includes(pkg)
            ? hiddenPackages.filter(p => p !== pkg)
            : [...hiddenPackages, pkg];
        setHiddenPackages(newList);
        await AsyncStorage.setItem('@hidden_apps', JSON.stringify(newList));
    };

    const changeBackground = async (bgId) => {
        setSelectedBg(bgId);
        await AsyncStorage.setItem('@selected_bg', bgId);
    };

    const saveSecuritySettings = async () => {
        await AsyncStorage.setItem('@lock_type', lockType);
        await AsyncStorage.setItem('@lock_pin', lockPin);

        if (lockType === 'PATTERN') {
            if (lockPattern.length < 4) {
                Alert.alert("Pattern Too Short", "Please draw a pattern connecting at least 4 dots.");
                return;
            }
            await AsyncStorage.setItem('@lock_pattern', lockPattern.join(''));
        }

        Alert.alert("Security Saved", `Lock updated to ${lockType}.`);
    };

    const handleSignOut = () => {
        Alert.alert(
            "Unlink Device",
            "Are you sure you want to sign out and unlink this device from your shop?",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Unlink",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await auth.signOut();
                            await AsyncStorage.removeItem('@shop_name');
                            setShopName('');
                            setIsAuthorized(false);
                        } catch (error) {
                            Alert.alert("Error", "Failed to sign out.");
                        }
                    }
                }
            ]
        );
    };

    const getDotFromCoordinates = (x, y) => {
        for (let row = 0; row < GRID_SIZE; row++) {
            for (let col = 0; col < GRID_SIZE; col++) {
                const dotX = OFFSET + col * DOT_SPACING;
                const dotY = OFFSET + row * DOT_SPACING;
                if (Math.abs(x - dotX) < 30 && Math.abs(y - dotY) < 30) return row * GRID_SIZE + col + 1;
            }
        }
        return null;
    };

    const getDotCoordinates = (dotNum) => {
        const index = dotNum - 1;
        const row = Math.floor(index / GRID_SIZE);
        const col = index % GRID_SIZE;
        return { x: OFFSET + col * DOT_SPACING, y: OFFSET + row * DOT_SPACING };
    };

    const handleSwipe = (x, y) => {
        setActiveCoordinates({ x, y });
        const touchedDot = getDotFromCoordinates(x, y);
        if (touchedDot && !patternRef.current.includes(touchedDot)) {
            const newPattern = [...patternRef.current, touchedDot];
            patternRef.current = newPattern;
            setLockPattern(newPattern);
        }
    };

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onStartShouldSetPanResponderCapture: () => true,
            onMoveShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponderCapture: () => true,
            onPanResponderGrant: (evt) => {
                setLockPattern([]);
                patternRef.current = [];
                handleSwipe(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
            },
            onPanResponderMove: (evt) => handleSwipe(evt.nativeEvent.locationX, evt.nativeEvent.locationY),
            onPanResponderRelease: () => setActiveCoordinates({ x: -1, y: -1 })
        })
    ).current;

    // --- LOGIN SCREEN ---
    if (!isAuthorized) {
        return (
            <SafeAreaView style={tw`flex-1 bg-[#0F172A] justify-center items-center px-8`}>
                <Image source={require('../assets/pisulit_logo.png')} style={tw`w-24 h-24 mb-6`} resizeMode="contain" />
                <Text style={[tw`text-white text-2xl mb-2`, { fontFamily: 'Poppins-Bold' }]}>Owner Login</Text>
                <Text style={[tw`text-[#94A3B8] text-center mb-8`, { fontFamily: 'Poppins-Regular' }]}>Log in using your Web Portal account</Text>

                <TextInput 
                    style={[tw`bg-slate-800 w-full h-14 rounded-xl px-5 text-white mb-4 border border-slate-700`, { fontFamily: 'Poppins-Regular' }]} 
                    placeholder="Email" 
                    placeholderTextColor="#64748B" 
                    value={email} 
                    onChangeText={setEmail} 
                    autoCapitalize="none" 
                    keyboardType="email-address" 
                />
                <TextInput 
                    style={[tw`bg-slate-800 w-full h-14 rounded-xl px-5 text-white mb-6 border border-slate-700`, { fontFamily: 'Poppins-Regular' }]} 
                    placeholder="Password" 
                    placeholderTextColor="#64748B" 
                    secureTextEntry 
                    value={password} 
                    onChangeText={setPassword} 
                />

                <TouchableOpacity 
                    style={tw`bg-[#F58220] w-full h-14 rounded-xl justify-center items-center`} 
                    onPress={handleLogin} 
                    disabled={isLoading}
                >
                    {isLoading ? <ActivityIndicator color="#0F172A" /> : <Text style={[tw`text-[#0F172A] text-sm uppercase`, { fontFamily: 'Poppins-Bold' }]}>SYNC AND LOGIN</Text>}
                </TouchableOpacity>

                <TouchableOpacity style={tw`mt-6`} onPress={() => navigation.goBack()}>
                    <Text style={[tw`text-[#94A3B8]`, { fontFamily: 'Poppins-Medium' }]}>Cancel</Text>
                </TouchableOpacity>
            </SafeAreaView>
        );
    }

    // --- ADMIN DASHBOARD ---
    const AccordionHeader = ({ id, icon, title }) => (
        <TouchableOpacity 
            style={[tw`flex-row items-center p-5 bg-slate-800 rounded-xl mt-3 border border-slate-700`, expandedSection === id && tw`rounded-b-none border-b-0`]} 
            onPress={() => toggleSection(id)}
        >
            <Feather name={icon} size={20} color="#94A3B8" style={tw`mr-4`} />
            <Text style={[tw`text-white flex-1 text-sm`, { fontFamily: 'Poppins-Medium' }]}>{title}</Text>
            <Feather name={expandedSection === id ? "chevron-up" : "chevron-down"} size={22} color="#94A3B8" />
        </TouchableOpacity>
    );

    return (
        <SafeAreaView style={tw`flex-1 bg-[#0F172A]`}>
            {/* Header */}
            <View style={tw`flex-row justify-between items-center px-5 py-6 border-b border-slate-800`}>
                <Text style={[tw`text-white text-xl`, { fontFamily: 'Poppins-Bold' }]}>Admin Settings</Text>
                <TouchableOpacity onPress={() => navigation.goBack()} style={tw`bg-slate-800 p-2 rounded-full`}>
                    <Feather name="x" size={24} color="#F58220" />
                </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={tw`pb-10 px-4`}>

                {/* DEVICE DETAILS */}
                <AccordionHeader id="DEVICE_DETAILS" icon="smartphone" title="Device Details" />
                {expandedSection === 'DEVICE_DETAILS' && (
                    <View style={tw`bg-slate-800 p-5 rounded-b-xl border border-slate-700 border-t-0`}>
                        <Text style={[tw`text-[#94A3B8] text-xs mb-2`, { fontFamily: 'Poppins-Medium' }]}>Shop Name (Synced from Web)</Text>
                        <TextInput style={[tw`bg-slate-900 text-slate-500 px-4 py-3 rounded-lg mb-5 border border-slate-800`, { fontFamily: 'Poppins-Regular' }]} value={shopName} editable={false} />

                        <Text style={[tw`text-[#94A3B8] text-xs mb-2`, { fontFamily: 'Poppins-Medium' }]}>Phone Name (Must match Web Dashboard)</Text>
                        <TextInput style={[tw`bg-slate-900 text-white px-4 py-3 rounded-lg mb-5 border border-slate-700`, { fontFamily: 'Poppins-Regular' }]} value={phoneName} onChangeText={setPhoneName} />

                        <Text style={[tw`text-[#94A3B8] text-xs mb-2`, { fontFamily: 'Poppins-Medium' }]}>ESP32 IP Address (Coin Slot)</Text>
                        <TextInput style={[tw`bg-slate-900 text-white px-4 py-3 rounded-lg mb-5 border border-slate-700`, { fontFamily: 'Poppins-Regular' }]} value={espIp} onChangeText={setEspIp} keyboardType="numeric" />

                        <View style={tw`flex-row justify-end mt-2`}>
                            <TouchableOpacity style={tw`border border-[#F58220] py-2 px-6 rounded-lg`} onPress={saveDeviceDetails}>
                                <Text style={[tw`text-[#F58220] text-xs`, { fontFamily: 'Poppins-Medium' }]}>Save Details</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {/* SECURITY */}
                <AccordionHeader id="SECURITY" icon="shield" title="Security & Lock Screen" />
                {expandedSection === 'SECURITY' && (
                    <View style={tw`bg-slate-800 p-5 rounded-b-xl border border-slate-700 border-t-0`}>
                        <Text style={[tw`text-[#94A3B8] text-xs mb-3`, { fontFamily: 'Poppins-Medium' }]}>Choose Lock Type</Text>

                        <View style={tw`flex-row mb-6`}>
                            <TouchableOpacity
                                style={[tw`flex-1 py-3 border border-slate-600 rounded-l-lg`, lockType === 'PIN' ? tw`bg-[#F58220] border-[#F58220]` : tw`bg-slate-900`]}
                                onPress={() => setLockType('PIN')}
                            >
                                <Text style={[tw`text-center text-xs`, lockType === 'PIN' ? tw`text-[#0F172A] font-bold` : tw`text-[#94A3B8]`, { fontFamily: 'Poppins-Medium' }]}>PIN Code</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[tw`flex-1 py-3 border border-slate-600 rounded-r-lg border-l-0`, lockType === 'PATTERN' ? tw`bg-[#F58220] border-[#F58220]` : tw`bg-slate-900`]}
                                onPress={() => setLockType('PATTERN')}
                            >
                                <Text style={[tw`text-center text-xs`, lockType === 'PATTERN' ? tw`text-[#0F172A] font-bold` : tw`text-[#94A3B8]`, { fontFamily: 'Poppins-Medium' }]}>Draw Pattern</Text>
                            </TouchableOpacity>
                        </View>

                        {lockType === 'PIN' ? (
                            <>
                                <Text style={[tw`text-[#94A3B8] text-xs mb-2`, { fontFamily: 'Poppins-Medium' }]}>Set New Device PIN</Text>
                                <TextInput
                                    style={[tw`bg-slate-900 text-white px-4 py-3 rounded-lg mb-5 border border-slate-700 tracking-widest text-center`, { fontFamily: 'Poppins-Bold' }]}
                                    value={lockPin}
                                    onChangeText={setLockPin}
                                    keyboardType="numeric"
                                    maxLength={8}
                                />
                            </>
                        ) : (
                            <View style={tw`items-center mb-6`}>
                                <Text style={[tw`text-[#94A3B8] text-xs mb-4 text-center`, { fontFamily: 'Poppins-Medium' }]}>Draw to set new Admin Pattern</Text>

                                <View {...panResponder.panHandlers} style={[tw`bg-slate-900 rounded-2xl border border-slate-700`, { width: CONTAINER_SIZE, height: CONTAINER_SIZE }]}>
                                    <Svg width={CONTAINER_SIZE} height={CONTAINER_SIZE} style={tw`absolute`}>
                                        {lockPattern.map((dot, index) => {
                                            if (index === 0) return null;
                                            const prevDot = getDotCoordinates(lockPattern[index - 1]);
                                            const currDot = getDotCoordinates(dot);
                                            return <Line key={`line-${index}`} x1={prevDot.x} y1={prevDot.y} x2={currDot.x} y2={currDot.y} stroke={COLORS.primary} strokeWidth="4" />;
                                        })}
                                        {lockPattern.length > 0 && activeCoordinates.x !== -1 && (
                                            <Line
                                                x1={getDotCoordinates(lockPattern[lockPattern.length - 1]).x}
                                                y1={getDotCoordinates(lockPattern[lockPattern.length - 1]).y}
                                                x2={activeCoordinates.x}
                                                y2={activeCoordinates.y}
                                                stroke={COLORS.primary} strokeWidth="4"
                                            />
                                        )}
                                        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((dot) => {
                                            const coords = getDotCoordinates(dot);
                                            const isActive = lockPattern.includes(dot);
                                            return <Circle key={`dot-${dot}`} cx={coords.x} cy={coords.y} r={isActive ? 8 : 5} fill={isActive ? COLORS.primary : "rgba(148,163,184,0.3)"} />;
                                        })}
                                    </Svg>
                                </View>

                                <TouchableOpacity style={tw`mt-4`} onPress={() => { setLockPattern([]); patternRef.current = []; }}>
                                    <Text style={[tw`text-[#EF4444] text-xs`, { fontFamily: 'Poppins-Bold' }]}>CLEAR PATTERN</Text>
                                </TouchableOpacity>
                            </View>
                        )}

                        <View style={tw`flex-row justify-end mt-2`}>
                            <TouchableOpacity style={tw`bg-[#22C55E] py-3 px-6 rounded-lg`} onPress={saveSecuritySettings}>
                                <Text style={[tw`text-white text-xs uppercase`, { fontFamily: 'Poppins-Bold' }]}>Save Security</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {/* PERMISSIONS */}
                <AccordionHeader id="PERMISSIONS" icon="grid" title="App Permissions" />
                {expandedSection === 'PERMISSIONS' && (
                    <View style={tw`bg-slate-800 p-3 rounded-b-xl border border-slate-700 border-t-0`}>
                        {apps.map((app, i) => (
                            <View key={i} style={tw`flex-row items-center py-3 border-b border-slate-700 px-2`}>
                                <Image source={{ uri: `data:image/png;base64,${app.icon}` }} style={tw`w-10 h-10 rounded-lg bg-slate-900`} />
                                <View style={tw`flex-1 ml-4`}>
                                    <Text style={[tw`text-white text-sm`, { fontFamily: 'Poppins-Medium' }]}>{app.label}</Text>
                                    <Text style={[tw`text-[#94A3B8] text-[10px]`, { fontFamily: 'Poppins-Regular' }]}>{app.packageName}</Text>
                                </View>
                                <Switch
                                    value={!hiddenPackages.includes(app.packageName)}
                                    onValueChange={() => toggleAppVisibility(app.packageName)}
                                    trackColor={{ false: "#1E293B", true: "#F58220" }}
                                    thumbColor={!hiddenPackages.includes(app.packageName) ? "#FFFFFF" : "#94A3B8"}
                                />
                            </View>
                        ))}
                    </View>
                )}

                {/* THEME */}
                <AccordionHeader id="THEME" icon="layout" title="Theme Settings" />
                {expandedSection === 'THEME' && (
                    <View style={tw`bg-slate-800 p-5 rounded-b-xl border border-slate-700 border-t-0`}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            {BG_PRESETS.map((bg) => (
                                <TouchableOpacity 
                                    key={bg.id} 
                                    style={[tw`w-28 h-16 rounded-lg justify-center items-center mr-4 border`, { backgroundColor: bg.color }, selectedBg === bg.id ? tw`border-[#F58220]` : tw`border-slate-700`]} 
                                    onPress={() => changeBackground(bg.id)}
                                >
                                    <Text style={[tw`text-white text-xs`, { fontFamily: 'Poppins-Medium' }]}>{bg.name}</Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                )}

                {/* UNLINK / LOGOUT */}
                <TouchableOpacity
                    style={tw`mt-8 mb-6 py-4 rounded-xl border border-[#EF4444] bg-red-900/10 flex-row justify-center items-center`}
                    onPress={handleSignOut}
                >
                    <Feather name="log-out" size={18} color="#EF4444" style={tw`mr-3`} />
                    <Text style={[tw`text-[#EF4444] text-sm uppercase`, { fontFamily: 'Poppins-Bold' }]}>
                        UNLINK DEVICE
                    </Text>
                </TouchableOpacity>
                
            </ScrollView>
        </SafeAreaView>
    );
}