import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    View, Text, TextInput, SafeAreaView, Dimensions, TouchableOpacity,
    Alert, PanResponder, Animated, Easing
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import Svg, { Line, Circle } from 'react-native-svg';
import tw from 'twrnc';

// Firebase Imports
import { ref, update, onValue, get } from 'firebase/database';
import { db } from '../firebaseConfig';

const { width, height } = Dimensions.get('window');

const GRID_SIZE = 3;
const DOT_SPACING = 70;
const CONTAINER_SIZE = 240;
const OFFSET = (CONTAINER_SIZE - (GRID_SIZE - 1) * DOT_SPACING) / 2;

// Brand Colors
const COLORS = {
    primary: '#F58220', // Piso Orange
    dark: '#0F172A',    // Dark System
    white: '#FFFFFF',
    gray: '#94A3B8',
    success: '#22C55E',
    danger: '#EF4444'
};

export default function LockScreen({ navigation }) {
    const [shopName, setShopName] = useState('');
    const [phoneName, setPhoneName] = useState('');
    const [espIp, setEspIp] = useState('192.168.1.101');

    const [lockType, setLockType] = useState('PIN');
    const [savedPin, setSavedPin] = useState('1234');
    const [pinInput, setPinInput] = useState('');

    const [enteredPattern, setEnteredPattern] = useState([]);
    const [activeCoordinates, setActiveCoordinates] = useState({ x: -1, y: -1 });
    const enteredPatternRef = useRef([]);
    const savedPatternRef = useRef('123');
    const [lockoutTimer, setLockoutTimer] = useState(0);

    const [isSlotActive, setIsSlotActive] = useState(false);
    const [sessionCoins, setSessionCoins] = useState(0);
    const [pesosBalance, setPesosBalance] = useState(0);
    const [windowCountdown, setWindowCountdown] = useState(0);

    const progressAnim = useRef(new Animated.Value(1)).current;

    const formatId = (name) => name.replace(/[^a-zA-Z0-9]/g, '_');

    useFocusEffect(
        useCallback(() => {
            const fetchAndResetSettings = async () => {
                const sn = await AsyncStorage.getItem('@shop_name') || 'Zaki Phone Rental';
                const pn = await AsyncStorage.getItem('@phone_name') || 'CP - 01';
                const ip = await AsyncStorage.getItem('@esp_ip');
                const type = await AsyncStorage.getItem('@lock_type');
                const pin = await AsyncStorage.getItem('@lock_pin');
                const pattern = await AsyncStorage.getItem('@lock_pattern');
                const savedLockout = await AsyncStorage.getItem('@lockout_timestamp');

                setShopName(sn);
                setPhoneName(pn);
                if (ip) setEspIp(ip);
                if (type) setLockType(type);
                if (pin) setSavedPin(pin);
                if (pattern) savedPatternRef.current = pattern;

                await AsyncStorage.setItem('@session_active', 'false');
                await AsyncStorage.setItem('@current_time', '0');
                await AsyncStorage.setItem('@pesos_balance', '0');
                await AsyncStorage.setItem('@renter_name', 'Guest');

                setPesosBalance(0);
                setSessionCoins(0);

                if (savedLockout) {
                    const unlockTime = parseInt(savedLockout, 10);
                    const remainingSeconds = Math.ceil((unlockTime - Date.now()) / 1000);
                    if (remainingSeconds > 0) setLockoutTimer(remainingSeconds);
                }

                try {
                    const ownerId = formatId(sn);
                    const deviceId = formatId(pn);
                    update(ref(db, `owners/${ownerId}/devices/${deviceId}`), {
                        status: 'Locked',
                        secondsLeft: 0,
                        lastUpdated: Date.now()
                    });
                } catch (e) { }
            };
            fetchAndResetSettings();
        }, [])
    );

    useEffect(() => {
        if (!shopName || !phoneName) return;

        const ownerId = formatId(shopName);
        const deviceId = formatId(phoneName);
        const commandRef = ref(db, `owners/${ownerId}/devices/${deviceId}/remoteCommand`);

        const unsubscribe = onValue(commandRef, (snapshot) => {
            const command = snapshot.val();
            if (command) {
                if (command.startsWith('ADD_TIME_')) {
                    const secondsToAdd = parseInt(command.split('_')[2], 10);

                    update(ref(db, `owners/${ownerId}/devices/${deviceId}`), { remoteCommand: null });
                    startSessionFromRemote(secondsToAdd);
                } else if (command === 'FORCE_LOCK') {
                    update(ref(db, `owners/${ownerId}/devices/${deviceId}`), { remoteCommand: null });
                }
            }
        });

        return () => unsubscribe();
    }, [shopName, phoneName]);

    // --- HARDWARE LOCK (MUTEX) ADDED HERE ---
    const activateCoinSlot = async () => {
        try {
            const ownerId = formatId(shopName);
            const slotRef = ref(db, `owners/${ownerId}/coinSlot`);

            const snapshot = await get(slotRef);
            const slotData = snapshot.val();

            if (slotData && slotData.isBusy && (Date.now() - slotData.timestamp < 20000) && slotData.activeDevice !== phoneName) {
                Alert.alert("Scanner Busy", `Currently in use by ${slotData.activeDevice}. Please wait a moment.`);
                return;
            }

            await update(slotRef, {
                isBusy: true,
                activeDevice: phoneName,
                timestamp: Date.now()
            });

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3000);
            await fetch(`http://${espIp}/toggle?state=true`, { signal: controller.signal });
            clearTimeout(timeoutId);

            setSessionCoins(0);
            setIsSlotActive(true);
            setWindowCountdown(15);

            progressAnim.setValue(1);
            Animated.timing(progressAnim, { toValue: 0, duration: 15000, easing: Easing.linear, useNativeDriver: false }).start();
        } catch (error) {
            const ownerId = formatId(shopName);
            update(ref(db, `owners/${ownerId}/coinSlot`), { isBusy: false });
            Alert.alert("Hardware Error", `Could not connect to ESP32 at ${espIp}.`);
        }
    };

    const closeCoinSlot = (action = 'BANK') => {
        progressAnim.stopAnimation();

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000);
        fetch(`http://${espIp}/toggle?state=false`, { signal: controller.signal })
            .then(() => clearTimeout(timeoutId))
            .catch(e => { });

        try {
            const ownerId = formatId(shopName);
            update(ref(db, `owners/${ownerId}/coinSlot`), {
                isBusy: false,
                activeDevice: null
            });
        } catch (e) { }

        setIsSlotActive(false);
        setWindowCountdown(0);

        if (action === 'CONNECT') {
            const totalCoinsToUse = sessionCoins + pesosBalance;
            if (totalCoinsToUse > 0) startSession(totalCoinsToUse);
        } else if (action === 'BANK') {
            const newBalance = pesosBalance + sessionCoins;
            setPesosBalance(newBalance);
            AsyncStorage.setItem('@pesos_balance', newBalance.toString());
            setSessionCoins(0);
        }
    };

    const startSession = async (totalCoins) => {
        const newTime = totalCoins * 600; // 10 mins per unit
        await AsyncStorage.multiSet([
            ['@session_active', 'true'],
            ['@current_time', newTime.toString()],
            ['@pesos_balance', '0']
        ]);

        setTimeout(() => {
            navigation.replace("ClientHome");
            try {
                const ownerId = formatId(shopName);
                const deviceId = formatId(phoneName);
                update(ref(db, `owners/${ownerId}/devices/${deviceId}`), {
                    status: 'Active',
                    secondsLeft: newTime,
                    renterName: 'Guest',
                    lastUpdated: Date.now()
                });
            } catch (e) { }
        }, 10);
    };

    const startSessionFromRemote = async (secondsToAdd) => {
        await AsyncStorage.multiSet([
            ['@session_active', 'true'],
            ['@current_time', secondsToAdd.toString()],
            ['@pesos_balance', '0']
        ]);

        setTimeout(() => {
            navigation.replace("ClientHome");
            try {
                const ownerId = formatId(shopName);
                const deviceId = formatId(phoneName);
                update(ref(db, `owners/${ownerId}/devices/${deviceId}`), {
                    status: 'Active',
                    secondsLeft: secondsToAdd,
                    renterName: 'Remote Add',
                    lastUpdated: Date.now()
                });
            } catch (e) { }
        }, 10);
    };

    // --- RFID POLLING UPDATED FOR newScan FLAG ---
    useEffect(() => {
        if (!isSlotActive || !espIp) return;
        const fetchStatus = async () => {
            try {
                const res = await fetch(`http://${espIp}/status`);
                const data = await res.json();

                if (data.newScan === true) {
                    setSessionCoins(prev => prev + 1);
                    setWindowCountdown(15);
                    progressAnim.setValue(1);
                    Animated.timing(progressAnim, { toValue: 0, duration: 15000, easing: Easing.linear, useNativeDriver: false }).start();
                }
            } catch (e) { }
        };
        const interval = setInterval(fetchStatus, 300);
        return () => clearInterval(interval);
    }, [isSlotActive, espIp]);

    useEffect(() => {
        let timer;
        if (isSlotActive && windowCountdown > 0) {
            timer = setInterval(() => setWindowCountdown(prev => prev - 1), 1000);
        } else if (isSlotActive && windowCountdown === 0) {
            closeCoinSlot('BANK');
        }
        return () => clearInterval(timer);
    }, [isSlotActive, windowCountdown]);

    useEffect(() => {
        let interval;
        if (lockoutTimer > 0) {
            interval = setInterval(() => setLockoutTimer(prev => prev - 1), 1000);
        }
        return () => clearInterval(interval);
    }, [lockoutTimer]);

    const progressWidth = progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
    const progressBarColor = progressAnim.interpolate({
        inputRange: [0, 0.3, 1],
        outputRange: [COLORS.danger, COLORS.primary, COLORS.success]
    });

    const handleWrongAttempt = async () => {
        const duration = 60;
        setLockoutTimer(duration);
        const unlockTime = Date.now() + (duration * 1000);
        await AsyncStorage.setItem('@lockout_timestamp', unlockTime.toString());
    };

    const handlePinChange = (val) => {
        setPinInput(val);
        if (val.length === savedPin.length) {
            if (val === savedPin) {
                setPinInput('');
                closeCoinSlot('BANK');
                navigation.navigate("AdminHome", { isAuth: true });
            } else {
                handleWrongAttempt();
            }
        }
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
        return { x: OFFSET + (index % GRID_SIZE) * DOT_SPACING, y: OFFSET + Math.floor(index / GRID_SIZE) * DOT_SPACING };
    };

    const handleSwipe = (x, y) => {
        setActiveCoordinates({ x, y });
        const touchedDot = getDotFromCoordinates(x, y);
        if (touchedDot && !enteredPatternRef.current.includes(touchedDot)) {
            const newPattern = [...enteredPatternRef.current, touchedDot];
            enteredPatternRef.current = newPattern;
            setEnteredPattern(newPattern);
        }
    };

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (evt) => handleSwipe(evt.nativeEvent.locationX, evt.nativeEvent.locationY),
            onPanResponderMove: (evt) => handleSwipe(evt.nativeEvent.locationX, evt.nativeEvent.locationY),
            onPanResponderRelease: () => {
                setActiveCoordinates({ x: -1, y: -1 });
                const finalPattern = enteredPatternRef.current.join('');
                if (finalPattern.length > 0) {
                    if (finalPattern === savedPatternRef.current) {
                        setEnteredPattern([]);
                        enteredPatternRef.current = [];
                        closeCoinSlot('BANK');
                        navigation.navigate("AdminHome", { isAuth: true });
                    } else {
                        Alert.alert("Incorrect", "The pattern you entered is wrong.");
                        handleWrongAttempt();
                    }
                }
            }
        })
    ).current;

    return (
        <SafeAreaView style={tw`flex-1 bg-[#0F172A] items-center`}>
            {/* Header */}
            <View style={tw`items-center mt-12 w-full`}>
                <Text style={[tw`text-white text-2xl tracking-widest`, { fontFamily: 'Poppins-Bold' }]}>
                    {shopName || 'Zaki Phone Rental'}
                </Text>
                <Text style={[tw`text-[#22C55E] text-5xl mt-2`, { fontFamily: 'Poppins-Black' }]}>
                    {phoneName || 'CP - 01'}
                </Text>
                {pesosBalance > 0 && (
                    <View style={tw`bg-slate-800 px-4 py-2 rounded-full border border-[#22C55E] mt-4`}>
                        <Text style={[tw`text-[#22C55E] text-sm`, { fontFamily: 'Poppins-Bold' }]}>
                            Bank: ₱ {pesosBalance}.00
                        </Text>
                    </View>
                )}
            </View>

            {isSlotActive ? (
                <View style={tw`flex-1 w-full items-center justify-evenly`}>
                    {/* Active Session Container */}
                    <View style={tw`bg-slate-800 p-6 rounded-3xl w-5/6 items-center shadow-lg border border-slate-700`}>
                        <Text style={[tw`text-white text-xl text-center`, { fontFamily: 'Poppins-Bold' }]}>
                            TAP CARD / INSERT COIN
                        </Text>

                        <View style={tw`w-full h-2 bg-slate-700 rounded-full mt-4 overflow-hidden`}>
                            <Animated.View style={[tw`h-full rounded-full`, { width: progressWidth, backgroundColor: progressBarColor }]} />
                        </View>
                        <Text style={[tw`text-[#EF4444] text-xs mt-2`, { fontFamily: 'Poppins-Medium' }]}>
                            Window closes in {windowCountdown}s
                        </Text>

                        <View style={tw`flex-row items-center my-4`}>
                            <Text style={[tw`text-[#F58220] text-4xl`, { fontFamily: 'Poppins-Black' }]}>
                                💳 x {sessionCoins}
                            </Text>
                        </View>

                        <Text style={[tw`text-[#94A3B8] text-sm`, { fontFamily: 'Poppins-Medium' }]}>
                            Total Time: +{(sessionCoins + pesosBalance) * 10} Mins
                        </Text>

                        <View style={tw`flex-row gap-3 w-full mt-5`}>
                            <TouchableOpacity
                                style={tw`flex-1 bg-[#F58220] py-4 rounded-xl items-center shadow-lg`}
                                onPress={() => closeCoinSlot('CONNECT')}
                            >
                                <Text style={[tw`text-[#0F172A] text-sm`, { fontFamily: 'Poppins-Bold' }]}>CONNECT</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={tw`flex-1 bg-transparent border-2 border-slate-600 py-4 rounded-xl items-center`}
                                onPress={() => closeCoinSlot('BANK')}
                            >
                                <Text style={[tw`text-white text-sm`, { fontFamily: 'Poppins-Bold' }]}>CLOSE</Text>
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Admin Lock Input while Active */}
                    <View style={tw`items-center w-full`}>
                        {lockoutTimer > 0 ? (
                            <View style={tw`items-center p-4 bg-red-900/20 rounded-2xl border border-red-500/30`}>
                                <Feather name="alert-triangle" size={30} color="#EF4444" style={tw`mb-2`} />
                                <Text style={[tw`text-[#EF4444] text-xs text-center`, { fontFamily: 'Poppins-Medium' }]}>
                                    Admin locked. Try again in {lockoutTimer}s
                                </Text>
                            </View>
                        ) : (
                            <>
                                <Text style={[tw`text-[#94A3B8] text-xs mb-4 uppercase tracking-widest`, { fontFamily: 'Poppins-Bold' }]}>
                                    Access Admin Panel
                                </Text>
                                {lockType === 'PIN' ? (
                                    <TextInput
                                        style={[tw`bg-slate-800 w-36 h-14 text-white text-center rounded-2xl text-2xl border border-slate-700 tracking-widest`, { fontFamily: 'Poppins-Bold' }]}
                                        placeholder="****"
                                        placeholderTextColor="#475569"
                                        secureTextEntry
                                        keyboardType="numeric"
                                        value={pinInput}
                                        onChangeText={handlePinChange}
                                        maxLength={8}
                                    />
                                ) : (
                                    <View {...panResponder.panHandlers} style={{ width: CONTAINER_SIZE, height: CONTAINER_SIZE }}>
                                        <Svg width={CONTAINER_SIZE} height={CONTAINER_SIZE} style={tw`absolute top-0 left-0`}>
                                            {enteredPattern.map((dot, index) => {
                                                if (index === 0) return null;
                                                const prevDot = getDotCoordinates(enteredPattern[index - 1]);
                                                const currDot = getDotCoordinates(dot);
                                                return <Line key={`line-${index}`} x1={prevDot.x} y1={prevDot.y} x2={currDot.x} y2={currDot.y} stroke={COLORS.primary} strokeWidth="4" />;
                                            })}
                                            {enteredPattern.length > 0 && activeCoordinates.x !== -1 && (
                                                <Line x1={getDotCoordinates(enteredPattern[enteredPattern.length - 1]).x} y1={getDotCoordinates(enteredPattern[enteredPattern.length - 1]).y} x2={activeCoordinates.x} y2={activeCoordinates.y} stroke={COLORS.primary} strokeWidth="4" />
                                            )}
                                            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((dot) => {
                                                const coords = getDotCoordinates(dot);
                                                const isActive = enteredPattern.includes(dot);
                                                return <Circle key={`dot-${dot}`} cx={coords.x} cy={coords.y} r={isActive ? 8 : 5} fill={isActive ? COLORS.primary : "rgba(148, 163, 184, 0.2)"} />;
                                            })}
                                        </Svg>
                                    </View>
                                )}
                            </>
                        )}
                    </View>
                </View>
            ) : (
                <View style={tw`flex-1 justify-center items-center w-full`}>
                    {/* Idle State / Giant Insert Button */}
                    <TouchableOpacity
                        style={tw`bg-[#F58220] w-72 h-72 rounded-full justify-center items-center shadow-xl border-4 border-[#FDBA74]`}
                        onPress={activateCoinSlot}
                    >
                        <Feather name="play-circle" size={80} color="#0F172A" style={tw`mb-2`} />
                        <Text style={[tw`text-[#0F172A] text-2xl`, { fontFamily: 'Poppins-Black' }]}>TAP CARD</Text>
                        <Text style={[tw`text-[#0F172A]/80 mt-1 text-sm`, { fontFamily: 'Poppins-Bold' }]}>OR INSERT COIN</Text>
                    </TouchableOpacity>

                    {pesosBalance > 0 && (
                        <TouchableOpacity
                            style={tw`bg-[#22C55E] w-3/4 py-4 rounded-xl mt-8 shadow-md items-center`}
                            onPress={() => startSession(pesosBalance)}
                        >
                            <Text style={[tw`text-white text-sm`, { fontFamily: 'Poppins-Bold' }]}>USE BANK (₱{pesosBalance})</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        style={tw`bg-[#F58220] w-72 h-72 rounded-full justify-center items-center shadow-xl border-4 border-[#FDBA74]`}
                        onPress={() => navigation.navigate("AdminHome", { isAuth: true })} // <--- THIS FORCES ADMIN OPEN
                    >
                        <Feather name="settings" size={80} color="#0F172A" />
                        <Text style={[tw`text-[#0F172A] text-2xl`, { fontFamily: 'Poppins-Black' }]}>FIX SETTINGS</Text>
                    </TouchableOpacity>
                </View>
            )}
        </SafeAreaView>
    );
}