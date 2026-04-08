import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    View, Text, ScrollView, TouchableOpacity,
    NativeModules, Image, SafeAreaView, Dimensions, Alert,
    Animated, Easing, Linking, AppState
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import tw from 'twrnc';

// Firebase Imports (Added 'get' for Mutex check)
import { ref, update, onValue, get } from 'firebase/database';
import { db } from '../firebaseConfig';

const { KioskModule } = NativeModules;
const { width, height } = Dimensions.get('window');

// Brand Colors
const COLORS = {
    primary: '#F58220', // Piso Orange
    dark: '#0F172A',    // Dark System
    white: '#FFFFFF',
    gray: '#94A3B8',
    success: '#22C55E',
    danger: '#EF4444'
};

export default function ClientDashboard({ navigation }) {
    const [isLoaded, setIsLoaded] = useState(false);
    const [shopName, setShopName] = useState('Zaki Phone Rental');
    const [phoneName, setPhoneName] = useState('CP - 01');
    const [espIp, setEspIp] = useState('192.168.1.104');
    const [renterName, setRenterName] = useState('Guest');

    const [apps, setApps] = useState([]);
    const [secondsLeft, setSecondsLeft] = useState(0);

    const [isSlotActive, setIsSlotActive] = useState(false);
    const [sessionCoins, setSessionCoins] = useState(0);
    const [pesosBalance, setPesosBalance] = useState(0);
    const [windowCountdown, setWindowCountdown] = useState(0);

    const progressAnim = useRef(new Animated.Value(1)).current;
    const targetEndTimeRef = useRef(null);
    const announcedAlerts = useRef(new Set());

    const formatId = (name) => name.replace(/[^a-zA-Z0-9]/g, '_');

    useEffect(() => {
        const checkPerms = async () => {
            if (KioskModule && KioskModule.checkOverlayPermission) {
                const hasPerm = await KioskModule.checkOverlayPermission();
                if (!hasPerm) Linking.openSettings();
            }
        };
        checkPerms();
    }, []);

    useFocusEffect(
        useCallback(() => {
            const fetchData = async () => {
                const sessionActive = await AsyncStorage.getItem('@session_active');
                if (sessionActive !== 'true') {
                    navigation.replace("Lock");
                    return;
                }

                const sn = await AsyncStorage.getItem('@shop_name') || 'Zaki Phone Rental';
                const pn = await AsyncStorage.getItem('@phone_name') || 'CP - 01';
                const ip = await AsyncStorage.getItem('@esp_ip');
                const rn = await AsyncStorage.getItem('@renter_name');
                const bal = await AsyncStorage.getItem('@pesos_balance');
                const savedTime = await AsyncStorage.getItem('@current_time');
                const savedHidden = await AsyncStorage.getItem('@hidden_apps');

                setShopName(sn);
                setPhoneName(pn);
                if (ip) setEspIp(ip);
                if (rn) setRenterName(rn);
                if (bal) setPesosBalance(parseInt(bal));

                if (savedTime) {
                    const parsedTime = parseInt(savedTime);
                    setSecondsLeft(parsedTime);
                    targetEndTimeRef.current = Date.now() + (parsedTime * 1000);
                }

                setIsLoaded(true);

                setTimeout(async () => {
                    const hidden = savedHidden ? JSON.parse(savedHidden) : [];
                    if (KioskModule && KioskModule.getInstalledApps) {
                        const allApps = await KioskModule.getInstalledApps();
                        const visible = allApps.filter(app => !hidden.includes(app.packageName) && app.packageName !== 'com.jcrd1.Pisulit');
                        setApps(visible.sort((a, b) => a.label.localeCompare(b.label)));
                    }
                }, 150);
            };
            fetchData();
        }, [])
    );

    // REMOTE CONTROL LISTENER
    useEffect(() => {
        if (!isLoaded || !shopName || !phoneName) return;

        const ownerId = formatId(shopName);
        const deviceId = formatId(phoneName);
        const commandRef = ref(db, `owners/${ownerId}/devices/${deviceId}/remoteCommand`);

        const unsubscribe = onValue(commandRef, (snapshot) => {
            const command = snapshot.val();
            if (command) {
                if (command.startsWith('ADD_TIME_')) {
                    const secondsToAdd = parseInt(command.split('_')[2], 10);

                    setSecondsLeft(prev => {
                        const newTime = prev + secondsToAdd;
                        targetEndTimeRef.current = Date.now() + (newTime * 1000);
                        announcedAlerts.current.clear(); 

                        if (KioskModule && KioskModule.updateOverlay) {
                            KioskModule.updateOverlay(newTime.toString());
                        }

                        AsyncStorage.setItem('@current_time', newTime.toString());

                        update(ref(db, `owners/${ownerId}/devices/${deviceId}`), {
                            remoteCommand: null,
                            secondsLeft: newTime,
                            status: 'Active'
                        });

                        return newTime;
                    });
                } else if (command === 'FORCE_LOCK') {
                    update(ref(db, `owners/${ownerId}/devices/${deviceId}`), { remoteCommand: null });
                    endSessionAndLock();
                }
            }
        });

        return () => unsubscribe();
    }, [isLoaded, shopName, phoneName]);

    const syncStatusToFirebase = (status, timeLeft) => {
        try {
            const ownerId = formatId(shopName);
            const deviceId = formatId(phoneName);
            update(ref(db, `owners/${ownerId}/devices/${deviceId}`), {
                status: status,
                secondsLeft: timeLeft,
                lastUpdated: Date.now()
            });
        } catch (e) { }
    };

    const formatTime = (totalSeconds) => {
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        const secs = totalSeconds % 60;
        return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    useEffect(() => {
        let interval = null;
        if (!isSlotActive) {
            interval = setInterval(() => {
                if (!targetEndTimeRef.current) return;

                const now = Date.now();
                const remaining = Math.max(0, Math.floor((targetEndTimeRef.current - now) / 1000));

                setSecondsLeft(remaining);

                if (KioskModule && KioskModule.updateOverlay) {
                    KioskModule.updateOverlay(remaining.toString());
                }

                const checkAlert = (time, msg, rate = 1.0) => {
                    if (remaining <= time && remaining > 0 && !announcedAlerts.current.has(time)) {
                        Speech.speak(msg, { rate });
                        announcedAlerts.current.add(time);
                    }
                };

                checkAlert(300, "You have 5 minutes remaining.", 0.9);
                checkAlert(120, "You have 2 minutes left.", 0.9);
                checkAlert(60, "1 minute remaining. Please insert a coin to extend your time.", 0.9);
                checkAlert(5, "5", 1.1);
                checkAlert(4, "4", 1.1);
                checkAlert(3, "3", 1.1);
                checkAlert(2, "2", 1.1);
                checkAlert(1, "1", 1.1);

                if (remaining <= 0 && !announcedAlerts.current.has(0)) {
                    Speech.speak("Time is up. Locking screen.", { rate: 0.9 });
                    announcedAlerts.current.add(0);
                    clearInterval(interval);
                    endSessionAndLock();
                }

                if (remaining > 0 && remaining % 10 === 0) {
                    AsyncStorage.setItem('@current_time', remaining.toString());
                    syncStatusToFirebase('Active', remaining);
                }
            }, 1000);
        }
        return () => { if (interval) clearInterval(interval); };
    }, [isSlotActive]);

    useEffect(() => {
        return () => {
            if (KioskModule && KioskModule.stopOverlay) KioskModule.stopOverlay();
        };
    }, []);

    const endSessionAndLock = async () => {
        await AsyncStorage.setItem('@session_active', 'false');
        if (KioskModule && KioskModule.stopOverlay) KioskModule.stopOverlay();
        if (KioskModule && KioskModule.bringAppToFront) KioskModule.bringAppToFront();
        navigation.replace("Lock");
    };

    // --- HARDWARE LOCK (MUTEX) ADDED HERE ---
    const activateCoinSlot = async () => {
        try {
            const ownerId = formatId(shopName);
            const slotRef = ref(db, `owners/${ownerId}/coinSlot`);
            
            // 1. Check if the slot is currently being used by another phone
            const snapshot = await get(slotRef);
            const slotData = snapshot.val();
            
            if (slotData && slotData.isBusy && (Date.now() - slotData.timestamp < 20000) && slotData.activeDevice !== phoneName) {
                Alert.alert("Scanner Busy", `Currently in use by ${slotData.activeDevice}. Please wait a few seconds.`);
                return;
            }

            // 2. Lock the scanner in Firebase for THIS phone
            await update(slotRef, {
                isBusy: true,
                activeDevice: phoneName,
                timestamp: Date.now()
            });

            // 3. Connect to the ESP32 Hardware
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
            Alert.alert("Hardware Error", "Could not connect to the ESP32 Scanner.");
        }
    };

    const closeCoinSlot = async (action = 'BANK') => {
        progressAnim.stopAnimation();
        
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 2000);
            await fetch(`http://${espIp}/toggle?state=false`, { signal: controller.signal });
            clearTimeout(timeoutId);
        } catch (e) { }

        // Unlock the scanner in Firebase so other phones can use it
        try {
            const ownerId = formatId(shopName);
            await update(ref(db, `owners/${ownerId}/coinSlot`), {
                isBusy: false,
                activeDevice: null
            });
        } catch (e) { }

        setIsSlotActive(false);
        setWindowCountdown(0);

        if (action === 'CONNECT') {
            const totalCoinsToUse = sessionCoins + pesosBalance;
            if (totalCoinsToUse > 0) {
                const newTime = secondsLeft + (totalCoinsToUse * 600); // 10 mins per unit
                setSecondsLeft(newTime);
                targetEndTimeRef.current = Date.now() + (newTime * 1000);
                announcedAlerts.current.clear();

                if (KioskModule && KioskModule.updateOverlay) KioskModule.updateOverlay(newTime.toString());

                setPesosBalance(0);
                await AsyncStorage.setItem('@current_time', newTime.toString());
                await AsyncStorage.setItem('@pesos_balance', '0');
                syncStatusToFirebase('Active', newTime);
            }
        } else if (action === 'BANK') {
            const newBalance = pesosBalance + sessionCoins;
            setPesosBalance(newBalance);
            await AsyncStorage.setItem('@pesos_balance', newBalance.toString());
            setSessionCoins(0);
        }
    };

    const extendWithBank = async () => {
        if (pesosBalance > 0) {
            const newTime = secondsLeft + (pesosBalance * 600);
            setSecondsLeft(newTime);
            targetEndTimeRef.current = Date.now() + (newTime * 1000);
            announcedAlerts.current.clear();

            if (KioskModule && KioskModule.updateOverlay) KioskModule.updateOverlay(newTime.toString());

            setPesosBalance(0);
            await AsyncStorage.setItem('@current_time', newTime.toString());
            await AsyncStorage.setItem('@pesos_balance', '0');
            syncStatusToFirebase('Active', newTime);
        }
    };

    // --- RFID POLLING UPDATED FOR newScan FLAG ---
    useEffect(() => {
        if (!isSlotActive || !espIp) return;
        const fetchStatus = async () => {
            try {
                const res = await fetch(`http://${espIp}/status`);
                const data = await res.json();
                
                if (data.newScan === true) {
                    setSessionCoins(prev => prev + 1); // 1 RFID tap = 1 Unit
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
        const subscription = AppState.addEventListener('change', (nextAppState) => {
            if (nextAppState === 'active' && targetEndTimeRef.current && !isSlotActive) {
                const now = Date.now();
                const remaining = Math.max(0, Math.floor((targetEndTimeRef.current - now) / 1000));

                if (remaining <= 0) {
                    endSessionAndLock();
                }
            }
        });

        return () => {
            subscription.remove();
        };
    }, [isSlotActive]);

    const progressWidth = progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
    const progressBarColor = progressAnim.interpolate({ 
        inputRange: [0, 0.3, 1], 
        outputRange: [COLORS.danger, COLORS.primary, COLORS.success] 
    });

    return (
        <SafeAreaView style={tw`flex-1 bg-[#0F172A]`}>
            
            {/* Header */}
            <View style={tw`flex-row justify-between items-center p-5 mt-5`}>
                <View>
                    <Text style={[tw`text-white text-lg tracking-wider`, { fontFamily: 'Poppins-Bold' }]}>{shopName}</Text>
                    <Text style={[tw`text-[#94A3B8] text-xs mt-1`, { fontFamily: 'Poppins-Bold' }]}>
                        {renterName.toUpperCase()} • {phoneName}
                    </Text>
                    {pesosBalance > 0 && (
                        <Text style={[tw`text-[#22C55E] text-xs mt-1`, { fontFamily: 'Poppins-Bold' }]}>
                            Bank Balance: ₱{pesosBalance}.00
                        </Text>
                    )}
                </View>
                <View style={tw`bg-slate-800 p-3 rounded-2xl items-center border border-slate-700 min-w-[120px]`}>
                    <Text style={[tw`text-[#F58220] text-2xl`, { fontFamily: 'Poppins-Bold' }]}>{formatTime(secondsLeft)}</Text>
                    <Text style={[tw`text-[#94A3B8] text-[10px] tracking-widest mt-1`, { fontFamily: 'Poppins-Medium' }]}>REMAINING</Text>
                </View>
            </View>

            {/* App Grid */}
            <ScrollView contentContainerStyle={tw`flex-row flex-wrap p-2 pb-24`}>
                {apps.map((app, i) => (
                    <TouchableOpacity 
                        key={i} 
                        style={tw`w-1/4 items-center mb-6`} 
                        onPress={() => KioskModule.launchPackage(app.packageName)}
                    >
                        <View style={tw`bg-slate-800 p-1 rounded-2xl border border-slate-700`}>
                            <Image source={{ uri: `data:image/png;base64,${app.icon}` }} style={tw`w-14 h-14 rounded-xl`} />
                        </View>
                        <Text style={[tw`text-white text-[10px] mt-2 text-center`, { fontFamily: 'Poppins-Regular' }]} numberOfLines={1}>
                            {app.label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>

            {/* Coin Active Overlay */}
            {isSlotActive && (
                <View style={tw`absolute inset-0 bg-[#0F172A]/95 justify-center items-center z-50 p-6`}>
                    <Text style={tw`text-6xl mb-4`}>💳</Text>
                    <Text style={[tw`text-white text-2xl text-center mb-2`, { fontFamily: 'Poppins-Bold' }]}>
                        TAP CARD OR INSERT COIN
                    </Text>
                    
                    <View style={tw`w-4/5 h-2 bg-slate-800 rounded-full mt-4 overflow-hidden`}>
                        <Animated.View style={[tw`h-full rounded-full`, { width: progressWidth, backgroundColor: progressBarColor }]} />
                    </View>
                    <Text style={[tw`text-[#EF4444] text-xs mt-3 uppercase`, { fontFamily: 'Poppins-Medium' }]}>
                        Closing in {windowCountdown}s
                    </Text>

                    <View style={tw`flex-row items-center my-6`}>
                        <Text style={[tw`text-[#F58220] text-5xl`, { fontFamily: 'Poppins-Black' }]}>x {sessionCoins}</Text>
                        {pesosBalance > 0 && (
                            <Text style={[tw`text-white text-lg ml-3`, { fontFamily: 'Poppins-Bold' }]}>
                                (+₱{pesosBalance} Bank)
                            </Text>
                        )}
                    </View>

                    <Text style={[tw`text-[#22C55E] text-sm mb-10 uppercase tracking-widest`, { fontFamily: 'Poppins-Medium' }]}>
                        Added Time: +{(sessionCoins + pesosBalance) * 10} Mins
                    </Text>

                    <View style={tw`flex-row gap-4 w-full px-4`}>
                        <TouchableOpacity 
                            style={tw`flex-1 bg-[#F58220] py-4 rounded-full items-center shadow-lg`} 
                            onPress={() => closeCoinSlot('CONNECT')}
                        >
                            <Text style={[tw`text-[#0F172A] text-sm uppercase`, { fontFamily: 'Poppins-Bold' }]}>CONNECT</Text>
                        </TouchableOpacity>
                        <TouchableOpacity 
                            style={tw`flex-1 bg-transparent border-2 border-slate-600 py-4 rounded-full items-center`} 
                            onPress={() => closeCoinSlot('BANK')}
                        >
                            <Text style={[tw`text-white text-sm uppercase`, { fontFamily: 'Poppins-Bold' }]}>CLOSE</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {/* Navigation Footer */}
            <View style={tw`absolute bottom-8 w-full flex-row justify-center px-4`}>
                <TouchableOpacity 
                    style={tw`flex-row items-center bg-[#F58220] py-3 px-6 rounded-full mx-1 shadow-lg`} 
                    onPress={activateCoinSlot}
                >
                    <Feather name="plus-circle" size={16} color="#0F172A" />
                    <Text style={[tw`text-[#0F172A] ml-2 text-xs uppercase`, { fontFamily: 'Poppins-Bold' }]}>Extend</Text>
                </TouchableOpacity>

                {pesosBalance > 0 && (
                    <TouchableOpacity 
                        style={tw`flex-row items-center bg-[#22C55E] py-3 px-6 rounded-full mx-1 shadow-md`} 
                        onPress={extendWithBank}
                    >
                        <Feather name="dollar-sign" size={16} color="white" />
                        <Text style={[tw`text-white ml-1 text-xs uppercase`, { fontFamily: 'Poppins-Bold' }]}>Bank</Text>
                    </TouchableOpacity>
                )}

                <TouchableOpacity 
                    style={tw`flex-row items-center bg-slate-800 border border-slate-700 py-3 px-6 rounded-full mx-1`} 
                    onPress={endSessionAndLock}
                >
                    <Feather name="power" size={16} color="#EF4444" />
                    <Text style={[tw`text-white ml-2 text-xs uppercase`, { fontFamily: 'Poppins-Bold' }]}>End</Text>
                </TouchableOpacity>
            </View>

        </SafeAreaView>
    );
}