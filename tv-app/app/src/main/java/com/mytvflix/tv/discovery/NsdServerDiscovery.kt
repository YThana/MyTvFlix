package com.mytvflix.tv.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import kotlin.coroutines.resume

/**
 * [ServerDiscovery] with Android's network service discovery (mDNS/DNS-SD): finds `_mytvflix._tcp`
 * services on the home Wi-Fi. The system does the multicast, so no Wi-Fi multicast lock is needed.
 *
 * Not unit-tested (NsdManager needs a real device); screen logic is tested with a fake [ServerDiscovery].
 */
class NsdServerDiscovery(context: Context) : ServerDiscovery {
    private val nsd = context.applicationContext.getSystemService(NsdManager::class.java)

    override fun servers(): Flow<List<DiscoveredServer>> = callbackFlow {
        // Keyed by service name, which is unique on the network.
        val found = ConcurrentHashMap<String, DiscoveredServer>()
        val toResolve = Channel<NsdServiceInfo>(Channel.UNLIMITED)
        val infoCallbacks = ConcurrentHashMap<String, Any>()

        fun publish() {
            trySend(found.values.sortedBy { it.name.lowercase() })
        }

        fun update(info: NsdServiceInfo) {
            val server = info.toDiscoveredServer() ?: return
            found[info.serviceName] = server
            publish()
        }

        val discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(info: NsdServiceInfo) {
                toResolve.trySend(info)
            }

            override fun onServiceLost(info: NsdServiceInfo) {
                if (found.remove(info.serviceName) != null) publish()
            }

            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}

            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                channel.close() // Nothing can be found: the screen logic falls back to the remembered address.
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        }

        // Resolve found services one after another: before Android 14, only one resolve may run at a time.
        launch {
            for (info in toResolve) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    if (!infoCallbacks.containsKey(info.serviceName)) {
                        infoCallbacks[info.serviceName] = watchServiceInfo(info, ::update) {
                            if (found.remove(info.serviceName) != null) publish()
                        }
                    }
                } else {
                    resolveOnce(info)?.let(::update)
                }
            }
        }

        nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener)

        awaitClose {
            toResolve.close()
            runCatching { nsd.stopServiceDiscovery(discoveryListener) }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                infoCallbacks.values.forEach { callback ->
                    runCatching { nsd.unregisterServiceInfoCallback(callback as NsdManager.ServiceInfoCallback) }
                }
            }
        }
    }

    /** Android 14+: resolves the service and keeps following it, so a new IP address is picked up. */
    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun watchServiceInfo(
        info: NsdServiceInfo,
        onUpdated: (NsdServiceInfo) -> Unit,
        onLost: () -> Unit,
    ): NsdManager.ServiceInfoCallback {
        val callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {}
            override fun onServiceUpdated(serviceInfo: NsdServiceInfo) = onUpdated(serviceInfo)
            override fun onServiceLost() = onLost()
            override fun onServiceInfoCallbackUnregistered() {}
        }
        nsd.registerServiceInfoCallback(info, DirectExecutor, callback)
        return callback
    }

    /** Before Android 14: resolves the service once, retrying while another resolve is still running. */
    @Suppress("DEPRECATION")
    private suspend fun resolveOnce(info: NsdServiceInfo): NsdServiceInfo? {
        repeat(RESOLVE_ATTEMPTS) {
            val (resolved, errorCode) = suspendCancellableCoroutine { continuation ->
                nsd.resolveService(info, object : NsdManager.ResolveListener {
                    override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                        if (continuation.isActive) continuation.resume(serviceInfo to 0)
                    }

                    override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                        if (continuation.isActive) continuation.resume(null to errorCode)
                    }
                })
            }
            if (resolved != null) return resolved
            if (errorCode != NsdManager.FAILURE_ALREADY_ACTIVE) return null
            delay(RESOLVE_RETRY_DELAY_MS)
        }
        return null
    }

    @Suppress("DEPRECATION")
    private fun NsdServiceInfo.toDiscoveredServer(): DiscoveredServer? {
        val addresses: List<InetAddress> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            hostAddresses
        } else {
            listOfNotNull(host)
        }
        // The Server listens on IPv4; IPv6 is only a last resort.
        val address = addresses.firstOrNull { it is Inet4Address } ?: addresses.firstOrNull() ?: return null
        val host = address.hostAddress?.substringBefore('%') ?: return null
        val hostInUrl = if (address is Inet4Address) host else "[$host]"
        return DiscoveredServer(
            id = attributes["id"]?.decodeToString()?.takeIf { it.isNotBlank() },
            name = unescapeServiceName(serviceName),
            address = "http://$hostInUrl:$port",
        )
    }

    private object DirectExecutor : Executor {
        override fun execute(command: Runnable) = command.run()
    }

    private companion object {
        /** The service type the Server announces. */
        const val SERVICE_TYPE = "_mytvflix._tcp"
        const val RESOLVE_ATTEMPTS = 10
        const val RESOLVE_RETRY_DELAY_MS = 300L
    }
}

/** Some Android versions hand over service names with DNS escapes, such as "Mac\032mini" for "Mac mini". */
internal fun unescapeServiceName(name: String): String =
    Regex("""\\(\d{3})""").replace(name) { it.groupValues[1].toInt().toChar().toString() }
