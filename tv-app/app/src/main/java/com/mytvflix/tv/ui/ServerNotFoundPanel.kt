package com.mytvflix.tv.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Shown in place of a Library screen when the connected Server stops answering. */
@Composable
fun ServerNotFoundPanel(address: String, onTryAgain: () -> Unit, onSwitchServer: () -> Unit) {
    Box(Modifier.padding(top = 40.dp)) {
        ServerProblem(
            heading = "Can't find your Server",
            message = "Nothing answered at $address. Check that the computer is on and connected to Wi-Fi, " +
                "and that the Server is running.",
            onTryAgain = onTryAgain,
            otherAction = "Switch Server" to onSwitchServer,
        )
    }
}
